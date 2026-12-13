import { AppServerError } from "@chatgpt-mod/sdk"
import { Deferred, Effect, Exit, Option } from "effect"

import type { ModuleCache } from "./codex-react/modules.ts"
import { method as boundMethod } from "./codex-react/reflect.ts"
import type { BuildProfile } from "./profiles.ts"
import { findScope } from "./tabs/native.ts"
import { makeRespond } from "./traffic-respond.ts"
import {
  type CoreBridge,
  decodeIncoming,
  decodeOutgoing,
  type Interceptor,
  listenerSet,
  pipeline,
  type Traffic,
} from "./traffic.ts"

export type { ModuleCache } from "./codex-react/modules.ts"
export type { CoreBridge, Traffic } from "./traffic.ts"

const REQUEST_TIMEOUT = "20 seconds"
/** Requests of the app awaiting a result (bounded: results that never come are forgotten). */
const MAX_PENDING = 500

type Reply = Exit.Exit<unknown, AppServerError>
type Listeners = ReturnType<typeof listenerSet>

/** Adds the method of an app request to a bounded map, so its result can be named later. */
const remember = (pending: Map<string, string>, id: string, method: string) => {
  pending.set(id, method)
  if (pending.size > MAX_PENDING) {
    const oldest = pending.keys().next()
    if (oldest.done !== true) pending.delete(oldest.value)
  }
}

interface Channels {
  readonly notifications: Listeners
  readonly serverRequests: Listeners
  readonly sent: Listeners
  readonly results: Listeners
  /** Requests sent by the app: id → method. */
  readonly appPending: Map<string, string>
  /** Requests sent by the core: id → reply. */
  readonly ours: Map<string, (reply: Reply) => void>
}

const onIncoming = (view: Window, hostId: string, channels: Channels) => (event: MessageEvent) => {
  if (event.source !== view) return
  const message = Option.getOrUndefined(decodeIncoming(event.data))
  if (message === undefined || message.hostId !== hostId) return
  if (message.type === "mcp-notification") {
    channels.notifications.notify(message.method, message.params)
    return
  }
  if (message.type === "mcp-request") {
    channels.serverRequests.notify(message.request.method, message.request)
    return
  }
  const id = String(message.message.id)
  const error = message.message.error
  const reply = channels.ours.get(id)
  if (reply !== undefined) {
    reply(
      error === undefined
        ? Exit.succeed(message.message.result)
        : Exit.fail(new AppServerError({ method: id, message: error.message })),
    )
    return
  }
  const method = channels.appPending.get(id)
  channels.appPending.delete(id)
  if (method !== undefined && error === undefined) {
    channels.results.notify(method, message.message.result)
  }
}

const onOutgoing = (hostId: string, channels: Channels) => (event: Event) => {
  const detail: unknown = event instanceof CustomEvent ? event.detail : undefined
  const message = Option.getOrUndefined(decodeOutgoing(detail))
  if (message === undefined || message.hostId !== hostId) return
  const id = String(message.request.id)
  if (channels.ours.has(id)) return
  remember(channels.appPending, id, message.request.method)
  channels.sent.notify(message.request.method, message.request.params)
}

// Resolve the current scope per call. Never replay a failed write on the legacy channel.
const clientRequest =
  (
    doc: Document,
    profile: BuildProfile,
    client: NonNullable<BuildProfile["traffic"]["client"]>,
    modules: ModuleCache | undefined,
  ): Traffic["request"] =>
  (name, params) =>
    Effect.tryPromise({
      try: async () => {
        const scope = findScope(doc, profile.tabs)
        const factory = boundMethod(modules?.exports(client.module), client.factory)
        const manager = scope && factory?.(scope.raw, profile.traffic.hostId)
        const send = boundMethod(manager, profile.rpc.request)
        if (!send) throw new Error("Missing local Codex client")
        return await send(name, params)
      },
      catch: () => new AppServerError({ method: name, message: "Local Codex request failed" }),
    }).pipe(
      Effect.timeoutOrElse({
        duration: REQUEST_TIMEOUT,
        orElse: () => Effect.fail(new AppServerError({ method: name, message: "no response" })),
      }),
    )

const makeRequest = (view: Window, profile: BuildProfile, ours: Channels["ours"]) => {
  let counter = 0
  return (method: string, params: unknown) => {
    counter += 1
    const id = `chatgpt-mod-${counter}-${Date.now().toString(36)}`
    return Effect.gen(function* () {
      const send = profile.traffic.sender(view)
      if (send === null) {
        return yield* new AppServerError({ method, message: "this Codex build has no sender" })
      }
      const done = yield* Deferred.make<unknown, AppServerError>()
      ours.set(id, (reply) => {
        Deferred.doneUnsafe(done, reply)
      })
      const message = {
        type: "mcp-request",
        hostId: profile.traffic.hostId,
        request: { id, method, params },
      }
      yield* Effect.tryPromise({
        try: () => send(message),
        catch: (cause) => new AppServerError({ method, message: String(cause) }),
      })
      return yield* Deferred.await(done).pipe(
        Effect.timeoutOrElse({
          duration: REQUEST_TIMEOUT,
          orElse: () => Effect.fail(new AppServerError({ method, message: "no response" })),
        }),
        Effect.mapError((error) => new AppServerError({ method, message: error.message })),
      )
    }).pipe(Effect.ensuring(Effect.sync(() => ours.delete(id))))
  }
}

/** Interception of page → main messages, through the preload bridge (one handler per window). */
const makeIntercept = (
  profile: BuildProfile,
  bridge: CoreBridge | undefined,
): Traffic["intercept"] => {
  const chains = new Map<string, ReadonlyArray<Interceptor>>()
  let detach: (() => void) | undefined
  const handler = (payload: unknown) => {
    const message = Option.getOrUndefined(decodeOutgoing(payload))
    const chain = message === undefined ? undefined : chains.get(message.request.method)
    if (message === undefined || chain === undefined || chain.length === 0) return payload
    return pipeline(message.request.method, chain, message.request.params).then((params) => ({
      ...message,
      request: { ...message.request, params },
    }))
  }
  const release = (method: string, interceptor: Interceptor) => {
    const chain = (chains.get(method) ?? []).filter((entry) => entry !== interceptor)
    if (chain.length === 0) chains.delete(method)
    else chains.set(method, chain)
    if (chains.size > 0) return
    detach?.()
    detach = undefined
  }
  return (method, interceptor) => {
    if (bridge === undefined) {
      return Effect.succeed({
        _tag: "Unsupported",
        reason: "the chatgpt-mod preload is not loaded",
      })
    }
    return Effect.acquireRelease(
      Effect.sync(() => {
        chains.set(method, [...(chains.get(method) ?? []), interceptor])
        detach ??= bridge.intercept(profile.traffic.outgoingChannel, handler)
      }),
      () =>
        Effect.sync(() => {
          release(method, interceptor)
        }),
    ).pipe(Effect.as({ _tag: "Supported" } as const))
  }
}

/**
 * Traffic of one app window for a Codex build: messages from the main process arrive as window
 * "message" events, messages the page sends are announced by a window event, and requests are
 * sent with the page's own sender. Interception goes through the preload bridge.
 */
export const makeTraffic = (
  view: Window,
  profile: BuildProfile,
  bridge: CoreBridge | undefined,
  modules: ModuleCache | undefined,
) =>
  Effect.gen(function* () {
    const channels: Channels = {
      notifications: listenerSet(),
      serverRequests: listenerSet(),
      sent: listenerSet(),
      results: listenerSet(),
      appPending: new Map(),
      ours: new Map(),
    }
    const incoming = onIncoming(view, profile.traffic.hostId, channels)
    const outgoing = onOutgoing(profile.traffic.hostId, channels)
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        view.addEventListener("message", incoming)
        view.addEventListener(profile.traffic.outgoingEvent, outgoing)
      }),
      () =>
        Effect.sync(() => {
          view.removeEventListener("message", incoming)
          view.removeEventListener(profile.traffic.outgoingEvent, outgoing)
        }),
    )
    return {
      notifications: channels.notifications.add,
      serverRequests: channels.serverRequests.add,
      sent: channels.sent.add,
      results: channels.results.add,
      request: profile.traffic.client
        ? clientRequest(view.document, profile, profile.traffic.client, modules)
        : makeRequest(view, profile, channels.ours),
      intercept: makeIntercept(profile, bridge),
      respond: makeRespond(view, profile),
    } satisfies Traffic
  })
