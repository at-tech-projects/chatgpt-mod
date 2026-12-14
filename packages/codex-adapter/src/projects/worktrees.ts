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
  Capabilities: "Capabilities",
  Checkpoint: "Checkpointed",
  ParkIgnored: "Parked",
  InspectSaved: "SavedChanges",
  ListSaved: "SavedList",
  DropSaved: "Dropped",
} as const satisfies Record<WorktreeRequest["_tag"], WorktreeReply["_tag"]>
// A lost read can be repeated. Every other operation may have changed the repository.
const readOnly = new Set<WorktreeRequest["_tag"]>([
  "Check",
  "Preflight",
  "PreviewCommit",
  "CommitReceipt",
  "Available",
  "Capabilities",
  "InspectSaved",
  "ListSaved",
])

// Saving and cleaning runs about ten Git commands, each limited to 20 seconds by the host.
const longRunning = (request: WorktreeRequest) =>
  request._tag === "Shelve" ||
  request._tag === "Checkpoint" ||
  request._tag === "ParkIgnored" ||
  (request._tag === "Acquire" && request.restore !== undefined)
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

// A restore must report the exact save it took. Any other Ready reply must not claim one.
const matchesRestore = (
  request: WorktreeRequest,
  reply: Extract<WorktreeReply, { _tag: "Ready" }>,
) => {
  const asked = request._tag === "Acquire" ? request.restore : undefined
  return asked === undefined ? reply.restored === undefined : reply.restored?.saved === asked
}

const matches = (request: WorktreeRequest, reply: WorktreeReply) =>
  reply._tag === "Error" ||
  (reply._tag === success[request._tag] &&
    (reply._tag !== "Ready" || (matchesCommit(request, reply) && matchesRestore(request, reply))))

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
      const failure = readOnly.has(operation) ? unavailable : unconfirmed
      return Effect.tryPromise(() => bridge.invoke(channel, request.value)).pipe(
        Effect.timeout(timeoutFor(request.value)),
        Effect.flatMap(decodeReply),
        Effect.map((reply) => (matches(request.value, reply) ? reply : failure)),
        Effect.orElseSucceed(() => failure),
      )
    },
  }
}
