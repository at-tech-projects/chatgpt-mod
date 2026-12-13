import type { Events, Notifications } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeApprovals } from "../approvals/approvals.ts"
import type { DomWatcher } from "../page/dom.ts"
import type { BuildProfile } from "../profiles.ts"
import { makeWorkspace } from "../projects/workspace.ts"
import type { Traffic } from "../traffic/channel.ts"
import type { RpcCalls } from "../traffic/rpc-port.ts"
import { makeChatNavigation } from "./chat-navigation.ts"
import { makeConversation } from "./conversation.ts"

/** Core services the chat services rely on. */
export interface CoreParts {
  readonly events: Events["Service"]
  readonly notifications: Notifications["Service"]
  /** Global switch: plugins may approve requests (core setting). */
  readonly autoApprove: () => boolean
}

/**
 * Workspace, conversation and approvals: the conversation tells user chats from auxiliary ones
 * with the workspace's recent chats, approvals read the chat scope and items it keeps.
 */
export const makeChatServices = (
  view: Window,
  profile: BuildProfile,
  watcher: DomWatcher,
  wires: { readonly traffic: Traffic; readonly rpc: RpcCalls },
  core: CoreParts & { readonly exact: boolean },
) =>
  Effect.gen(function* () {
    const doc = view.document
    const { traffic, rpc } = wires
    const workspace = yield* makeWorkspace(doc, profile, traffic, watcher)
    const conversation = yield* makeConversation({
      doc,
      profile,
      traffic,
      rpc,
      events: core.events,
      watcher,
      chats: workspace.chats,
    })
    const approvals = yield* makeApprovals({
      traffic,
      rpc,
      serverRequests: profile.rpc.serverRequests,
      conversation,
      notifications: core.notifications,
      autoApprove: core.autoApprove,
      canAnswer: profile.traffic.sender(view) !== null,
    })
    const chatNavigation = makeChatNavigation(doc, profile, core.exact, conversation)
    return { workspace, conversation, approvals, chatNavigation }
  })
