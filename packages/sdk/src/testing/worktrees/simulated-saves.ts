import type {
  CheckpointedChanges,
  ParkedFiles,
  RestoredChanges,
  ShelvedChanges,
  WorktreeFeature,
  WorktreeReply,
  WorktreeRequest,
} from "../../worktrees/worktrees.ts"
import {
  changedPaths,
  type Files,
  lineChanges,
  patchOf,
  restorable,
  withPaths,
} from "./simulated-files.ts"
import { type history, invalid, stableId } from "./simulated-history.ts"

type Request<T extends WorktreeRequest["_tag"]> = Extract<WorktreeRequest, { _tag: T }>
const conflict = { _tag: "Error", code: "Conflict" } as const
const dirtyReply = { _tag: "Error", code: "Dirty" } as const
const diverged = { _tag: "Error", code: "Diverged" } as const

export interface Copy {
  readonly id: string
  readonly branch: string
  readonly cwd: string
  readonly base: string
  readonly change: number
  readonly files: ReadonlyMap<string, string>
}

/** A Shelve request received by the simulated host and the changes it saved, if any. */
export interface SimulatedShelve {
  readonly agentId: string
  readonly key: string
  readonly saved: ShelvedChanges | null
}

export interface SaveState {
  readonly owners: Map<string, Copy>
  readonly heads: Map<string, string>
  readonly shelves: SimulatedShelve[]
  readonly checkpoints: (CheckpointedChanges & { readonly agentId: string })[]
  readonly parked: (ParkedFiles & { readonly agentId: string })[]
  readonly dropped: string[]
  readonly ignored: Set<string>
  readonly saves: Map<string, Map<string, ShelvedChanges>>
  readonly repeats: Map<string, { readonly base: string; readonly saved: ShelvedChanges }>
  readonly features: Set<WorktreeFeature>
  readonly currentHead: (branch: string) => string
  readonly graph: ReturnType<typeof history>
}

const listed = (paths: readonly string[]) => ({
  paths: paths.slice(0, 64),
  total: paths.length,
})

export const isDirty = (state: SaveState, copy: Copy) =>
  changedPaths(state.graph.files(state.currentHead(copy.branch)), copy.files).length > 0

// The same files on the same head always give the same save, like the host.
const saveCopy = (state: SaveState, copy: Copy) => {
  const base = state.currentHead(copy.branch)
  const revision = stableId("saved", base, JSON.stringify([...copy.files]))
  state.graph.record(revision, base, copy.files)
  const paths = changedPaths(state.graph.files(base), copy.files)
  const ref =
    "refs/codex-mod/saved/" + stableId(copy.branch).slice(0, 32) + "/" + revision.slice(0, 16)
  const saved = { revision, base, ref, ...listed(paths) }
  const all = state.saves.get(copy.branch) ?? new Map<string, ShelvedChanges>()
  all.set(revision, saved)
  state.saves.set(copy.branch, all)
  return saved
}

const holder = (
  state: SaveState,
  request: Request<"Shelve" | "Checkpoint" | "ParkIgnored">,
  branch: string,
) => {
  const copy = state.owners.get(request.agentId)
  return copy?.branch === branch ? copy : undefined
}

// Same order as the host. Ignored files refuse before anything is saved or cleaned.
export const shelveIn = (
  state: SaveState,
  request: Request<"Shelve">,
  branch: string,
): WorktreeReply => {
  const { agentId, key } = request
  if (state.graph.flags.legacy) return invalid
  const copy = holder(state, request, branch)
  if (!copy) return conflict
  const head = state.currentHead(branch)
  if (!isDirty(state, copy)) {
    const repeat = state.repeats.get(agentId)
    const saved = repeat?.base === head ? repeat.saved : null
    state.shelves.push({ agentId, key, saved })
    return { _tag: "Shelved", saved }
  }
  if (state.ignored.has(agentId)) return dirtyReply
  const saved = saveCopy(state, copy)
  state.owners.set(agentId, { ...copy, files: new Map(state.graph.files(head)) })
  state.repeats.set(agentId, { base: head, saved })
  state.shelves.push({ agentId, key, saved })
  return { _tag: "Shelved", saved }
}

export const checkpointIn = (
  state: SaveState,
  request: Request<"Checkpoint">,
  branch: string,
): WorktreeReply => {
  if (!state.features.has("checkpoint")) return invalid
  const copy = holder(state, request, branch)
  if (!copy) return conflict
  if (state.ignored.has(request.agentId)) return dirtyReply
  const head = state.currentHead(branch)
  if (!isDirty(state, copy))
    return { _tag: "Checkpointed", saved: null, head, skipped: [], skippedTotal: 0 }
  const saved = saveCopy(state, copy)
  const skipped = changedPaths(state.graph.files(head), copy.files).filter(
    (path) => !restorable(path),
  )
  const files = withPaths(copy.files, state.graph.files(head), skipped)
  const target = skipped.length === 0 ? saved.revision : stableId("checkpoint", saved.revision)
  state.graph.record(target, head, files)
  state.heads.set(branch, target)
  state.owners.set(request.agentId, { ...copy, base: target, files })
  const reply = { saved, head: target, skipped: skipped.slice(0, 64), skippedTotal: skipped.length }
  state.checkpoints.push({ ...reply, agentId: request.agentId })
  return { _tag: "Checkpointed", ...reply }
}

export const parkIn = (
  state: SaveState,
  request: Request<"ParkIgnored">,
  branch: string,
): WorktreeReply => {
  if (!state.features.has("park-ignored")) return invalid
  const copy = holder(state, request, branch)
  if (!copy) return conflict
  if (!state.ignored.delete(request.agentId)) return { _tag: "Parked", parked: null }
  const count = state.parked.filter(({ agentId }) => agentId === request.agentId).length
  const path = "/virtual/ignored/" + request.agentId + "-" + String(count + 1)
  const parked = { path, entries: ["node_modules/"], total: 1 }
  state.parked.push({ ...parked, agentId: request.agentId })
  return { _tag: "Parked", parked }
}

const combine = (state: SaveState, parent: string, head: string, saved: string) => {
  const files = (revision: string) => state.graph.files(revision)
  if (parent === head) return { files: files(saved), merged: false }
  if (!state.graph.contains(parent, head)) return null
  const mine = changedPaths(files(parent), files(saved))
  const theirs = new Set(changedPaths(files(parent), files(head)))
  if (mine.some((path) => theirs.has(path))) return null
  return { files: withPaths(files(head), files(saved), mine), merged: true }
}

/** The head a new copy reaches when it takes a save of its key, with the host's rules. */
export const restorePlan = (
  state: SaveState,
  branch: string,
  head: string,
  saved: string,
):
  | { readonly target: string; readonly files: Files; readonly restored: RestoredChanges }
  | WorktreeReply => {
  const entry = state.saves.get(branch)?.get(saved)
  if (!entry || state.graph.contains(saved, head)) return invalid
  const combined = combine(state, entry.base, head, saved)
  if (!combined) return diverged
  const headFiles = state.graph.files(head)
  const changes = changedPaths(headFiles, combined.files)
  const skipped = changes.filter((path) => !restorable(path))
  const files = withPaths(combined.files, headFiles, skipped)
  const kept = !combined.merged && skipped.length === 0
  const target = kept ? saved : stableId("restore", head, saved)
  if (!kept) state.graph.record(target, head, files)
  const restored = {
    saved,
    from: head,
    merged: combined.merged,
    ...listed(changes.filter(restorable)),
    skipped: skipped.slice(0, 64),
    skippedTotal: skipped.length,
  }
  return { target, files, restored }
}

const applies = (state: SaveState, parent: string, head: string | undefined, saved: string) => {
  if (head === undefined) return "conflict" as const
  if (state.graph.contains(saved, head)) return "contained" as const
  if (parent === head) return "direct" as const
  return combine(state, parent, head, saved) ? ("merge" as const) : ("conflict" as const)
}

export const inspectIn = (
  state: SaveState,
  request: Request<"InspectSaved">,
  branch: string,
): WorktreeReply => {
  if (!state.features.has("saved-changes")) return invalid
  const entry = state.saves.get(branch)?.get(request.revision)
  if (!entry) return invalid
  const head = state.heads.get(branch)
  const before = state.graph.files(entry.base)
  const after = state.graph.files(entry.revision)
  const now = state.graph.files(head ?? entry.base)
  const paths = changedPaths(before, after)
  const files = paths.slice(0, 200).map((path) => {
    const { added, removed } = lineChanges(before.get(path), after.get(path))
    return {
      path,
      change: before.has(path) ? (after.has(path) ? "modified" : "deleted") : "added",
      binary: (after.get(path) ?? "").includes("\0"),
      added,
      removed,
      restorable: restorable(path),
      atHead: now.get(path) === after.get(path) ? "saved" : now.has(path) ? "changed" : "missing",
    } as const
  })
  return {
    _tag: "SavedChanges",
    revision: entry.revision,
    base: entry.base,
    applies: applies(state, entry.base, head, entry.revision),
    files,
    total: paths.length,
    patch: patchOf(before, after, paths.filter(restorable)),
    truncated: false,
  }
}

export const listIn = (state: SaveState, branch: string): WorktreeReply =>
  state.features.has("saved-changes")
    ? { _tag: "SavedList", entries: [...(state.saves.get(branch)?.values() ?? [])].slice(0, 64) }
    : invalid

export const dropIn = (
  state: SaveState,
  request: Request<"DropSaved">,
  branch: string,
): WorktreeReply => {
  if (!state.features.has("saved-changes")) return invalid
  if (state.saves.get(branch)?.delete(request.revision) === true)
    state.dropped.push(request.revision)
  return { _tag: "Dropped" }
}
