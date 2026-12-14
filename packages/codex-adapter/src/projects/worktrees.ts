import {
  WorktreeAccessReply,
  WorktreeAccessRequest,
  WorktreeReply,
  WorktreeRequest,
  type Worktrees,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import type { CoreBridge } from "../traffic/channel.ts"

const strict = { onExcessProperty: "error" } as const
const decodeRequest = Schema.decodeUnknownOption(WorktreeRequest, strict)
const decodeReply = Schema.decodeUnknownEffect(WorktreeReply, strict)
const decodeAccessRequest = Schema.decodeUnknownOption(WorktreeAccessRequest, strict)
const decodeAccessReply = Schema.decodeUnknownEffect(WorktreeAccessReply)
const unavailable = { _tag: "Error", code: "Unavailable" } as const
const unconfirmed = { _tag: "Error", code: "Unconfirmed" } as const
const success = {
  Acquire: "Ready",
  Release: "Released",
  Check: "Ready",
  Preflight: "Ready",
  PreviewCommit: "Ready",
  Commit: "Ready",
  CommitReceipt: "Ready",
  Available: "Available",
  Integrate: "Integrated",
  Shelve: "Shelved",
} as const

// Saving and cleaning runs about ten Git commands, each limited to 20 seconds by the host.
const longRunning = (request: WorktreeRequest) => request._tag === "Shelve"
const timeoutFor = (request: WorktreeRequest) =>
  longRunning(request) ? "120 seconds" : "30 seconds"

const matchesCommit = (
  request: WorktreeRequest,
  reply: Extract<WorktreeReply, { _tag: "Ready" }>,
) => {
  const { commit } = reply
  if (!("turnId" in request)) return commit === undefined
  if (commit === null) return request._tag === "CommitReceipt"
  if (commit === undefined || commit.turnId !== request.turnId) return false
  if (request._tag === "PreviewCommit")
    return commit.revision === null && commit.base === request.base && reply.head === request.base
  if (commit.revision !== reply.head || commit.base === reply.head) return false
  return (
    request._tag === "CommitReceipt" ||
    (request.base === commit.base && request.fingerprint === commit.fingerprint)
  )
}

const matches = (request: WorktreeRequest, reply: WorktreeReply) =>
  reply._tag === "Error" ||
  (reply._tag === success[request._tag] &&
    (reply._tag !== "Ready" || matchesCommit(request, reply)))

const accessFor = (bridge: CoreBridge | undefined): Pick<Worktrees["Service"], "requestAccess"> => {
  const channel = bridge?.channels.worktreeAccess
  if (bridge === undefined || channel === undefined || channel.length === 0) return {}
  return {
    requestAccess: (input) => {
      const request = decodeAccessRequest(input)
      if (Option.isNone(request)) return Effect.succeed("Unavailable")
      // The native confirmation waits for the user, independently of Git operation timeouts.
      return Effect.tryPromise(() => bridge.invoke(channel, request.value)).pipe(
        Effect.flatMap(decodeAccessReply),
        Effect.orElseSucceed(() => "Unavailable" as const),
      )
    },
  }
}

export const makeWorktrees = (bridge: CoreBridge | undefined): Worktrees["Service"] => {
  const access = accessFor(bridge)
  const channel = bridge?.channels.worktree
  if (bridge === undefined || channel === undefined || channel.length === 0) {
    return { ...access, execute: () => Effect.succeed(unavailable) }
  }
  return {
    ...access,
    execute: (input) => {
      const request = decodeRequest(input)
      if (Option.isNone(request)) return Effect.succeed({ _tag: "Error", code: "InvalidRequest" })
      const operation = request.value._tag
      const failure =
        operation === "Acquire" ||
        operation === "Release" ||
        operation === "Commit" ||
        operation === "Integrate" ||
        operation === "Shelve"
          ? unconfirmed
          : unavailable
      return Effect.tryPromise(() => bridge.invoke(channel, request.value)).pipe(
        Effect.timeout(timeoutFor(request.value)),
        Effect.flatMap(decodeReply),
        Effect.map((reply) => (matches(request.value, reply) ? reply : failure)),
        Effect.orElseSucceed(() => failure),
      )
    },
  }
}
