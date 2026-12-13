import type {
  AgentSettings,
  AppServer,
  Approvals,
  ChatNavigation,
  Composer,
  ConversationState,
  SessionSurfaces,
  Workspace,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeAgentSettings } from "./chat/agent-settings.ts"
import { type CoreParts, makeChatServices } from "./chat/chat-services.ts"
import { makeComposer } from "./composer/composer.ts"
import type { DomWatcher } from "./page/dom.ts"
import type { BuildProfile } from "./profiles.ts"
import { publishSessionServices } from "./sessions/services.ts"
import { type CoreBridge, makeTraffic, type ModuleCache, type Traffic } from "./traffic/live.ts"
import { makeRpcCalls, type RpcCalls } from "./traffic/rpc-port.ts"

/**
 * Requests are intercepted on both paths the page uses: the RPC call carrying app-server
 * requests (most of them on 26.1201) and the page → main messages (through the preload).
 */
const appServer = (
  traffic: Traffic,
  rpc: RpcCalls,
  profile: BuildProfile,
): AppServer["Service"] => ({
  request: traffic.request,
  notifications: (method, listener) =>
    traffic.notifications((received, params) => {
      if (received === method) listener(params)
    }),
  interceptRequests: (method, transform) =>
    Effect.gen(function* () {
      yield* rpc.intercept(profile.rpc.request, async ([name, params, ...rest]) =>
        name === method ? [name, await transform(params), ...rest] : [name, params, ...rest],
      )
      yield* traffic.intercept(method, transform)
      return { _tag: "Supported" } as const
    }),
})

const portOf = (channel: unknown, end: string): unknown =>
  typeof channel === "object" && channel !== null ? Reflect.get(channel, end) : null

/** Prototype of the ports `new MessageChannel()` creates in the page (RPC calls go through them). */
const portPrototype = (view: Window): object => {
  const found: unknown =
    Reflect.get(view, "MessageChannel") ?? Reflect.get(globalThis, "MessageChannel")
  if (typeof found !== "function") return {}
  const channel: unknown = Reflect.construct(found, [])
  const proto: unknown = Object.getPrototypeOf(portOf(channel, "port1") ?? {})
  for (const end of ["port1", "port2"]) {
    const port = portOf(channel, end)
    const close: unknown =
      typeof port === "object" && port !== null ? Reflect.get(port, "close") : null
    if (typeof close === "function") Reflect.apply(close, port, [])
  }
  return typeof proto === "object" && proto !== null ? proto : {}
}

interface CodexServices {
  readonly surfaces: SessionSurfaces["Service"]
  readonly appServer: AppServer["Service"]
  readonly conversation: ConversationState["Service"]
  readonly chatNavigation: ChatNavigation["Service"]
  /** `seen`: approval requests decoded, read by the conformance probe. */
  readonly approvals: Approvals["Service"] & { readonly seen: () => number }
  readonly composer: Composer["Service"]
  readonly workspace: Workspace["Service"]
  readonly agent: AgentSettings["Service"]
  /** Internal: the two traffic paths, observed by the conformance probe. */
  readonly rpc: RpcCalls
  readonly traffic: Traffic
}

/** Services built on the page's traffic with its main process (app-server, prompts, chats). */
export const makeCodexServices = (
  view: Window,
  profile: BuildProfile,
  watcher: DomWatcher,
  bridge: CoreBridge | undefined,
  core: CoreParts & { readonly exact: boolean; readonly modules: ModuleCache | undefined },
) =>
  Effect.gen(function* () {
    const doc = view.document
    const traffic = yield* makeTraffic(view, profile, bridge, core.modules)
    const rpc = yield* makeRpcCalls(portPrototype(view))
    const { workspace, conversation, approvals, chatNavigation } = yield* makeChatServices(
      view,
      profile,
      watcher,
      { traffic, rpc },
      core,
    )
    const services = yield* publishSessionServices(
      doc,
      profile,
      watcher,
      bridge,
      core.exact,
      conversation,
      appServer(traffic, rpc, profile),
      workspace,
    )
    return {
      ...services,
      conversation,
      chatNavigation,
      approvals,
      composer: yield* makeComposer(doc, profile, rpc, watcher, core.exact),
      workspace,
      agent: yield* makeAgentSettings(traffic, conversation),
      rpc,
      traffic,
    } satisfies CodexServices
  })
