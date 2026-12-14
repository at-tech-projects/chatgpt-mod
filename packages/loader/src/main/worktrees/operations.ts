import type { WorktreeFeature, WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { checkpoint } from "./checkpoint.ts"
import type { Receipt } from "./files.ts"
import { branchHead } from "./git.ts"
import { parkIgnored } from "./park.ts"
import { restoreInto } from "./restore-checkout.ts"
import type { Ticket } from "./restore.ts"
import { dropSaved, inspectSaved, listSaved } from "./saved.ts"
import { type Lease, shelve } from "./shelve.ts"

export { withLineEndings } from "./line-endings.ts"
export { restoreInto, restorePlan } from "./restore-checkout.ts"

type SavedRequest = Extract<WorktreeRequest, { _tag: "ListSaved" | "InspectSaved" | "DropSaved" }>

/** Operations this host performs beyond the original lease, commit and shelve contract. */
export const features: readonly WorktreeFeature[] = [
  "restore",
  "checkpoint",
  "saved-changes",
  "park-ignored",
]

/** A lost reply to these requests may hide a change to the repository. */
export const mutating = new Set<WorktreeRequest["_tag"]>([
  "Acquire",
  "Release",
  "Commit",
  "Integrate",
  "Shelve",
  "Checkpoint",
  "ParkIgnored",
  "DropSaved",
])

export const isSavedRequest = (request: WorktreeRequest): request is SavedRequest =>
  request._tag === "ListSaved" || request._tag === "InspectSaved" || request._tag === "DropSaved"

/** Saves of one key, without any lease. A key without a branch has no save. */
export const savedRequest = (ticket: Ticket, previous: Receipt | null, request: SavedRequest) =>
  Effect.gen(function* () {
    if (request._tag === "ListSaved")
      return previous === null
        ? ({ _tag: "SavedList", entries: [] } as const)
        : yield* listSaved(ticket)
    if (previous === null) return yield* Effect.fail("InvalidRequest" as const)
    if (request._tag === "DropSaved") return yield* dropSaved(ticket, request.revision)
    const head = yield* branchHead({ ...ticket, cwd: ticket.root })
    return yield* inspectSaved(ticket, request, head, request.revision)
  })

/** Operations of the lease holder on its own checkout. Others resume the lease. */
export const ownerOperation = (lease: Lease, request: WorktreeRequest) => {
  if (request._tag === "Shelve") return shelve(lease)
  if (request._tag === "ParkIgnored") return parkIgnored(lease)
  if (request._tag === "Checkpoint") return checkpoint(lease, request)
  if (request._tag !== "Acquire" || request.restore === undefined) return null
  if (lease.receipt.phase !== "active") return Effect.fail("Unconfirmed" as const)
  return restoreInto(lease, request, request.restore)
}
