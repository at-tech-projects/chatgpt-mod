import { Effect } from "effect"

import type {
  WorktreeAccessReply,
  WorktreeAccessRequest,
  WorktreeReply,
  WorktreeRequest,
  Worktrees,
} from "../../worktrees/worktrees.ts"
import { record } from "./simulated-commits.ts"
import { controlsFor } from "./simulated-controls.ts"
import { invalid } from "./simulated-history.ts"
import {
  checkpointIn,
  type Copy,
  dropIn,
  inspectIn,
  isDirty,
  listIn,
  parkIn,
  restorePlan,
  shelveIn,
} from "./simulated-saves.ts"
import { state, type State } from "./simulated-state.ts"

type Acquire = Extract<WorktreeRequest, { _tag: "Acquire" }>
type Leased = Extract<WorktreeRequest, { _tag: "Acquire" | "Release" | "Check" | "Preflight" }>
const readOnlyRequests = new Set([
  "Check",
  "Preflight",
  "Available",
  "Capabilities",
  "InspectSaved",
  "ListSaved",
  "PreviewCommit",
  "CommitReceipt",
])
const conflict = { _tag: "Error", code: "Conflict" } as const

const branchOf = ({
  plugin,
  projectId,
  chatId,
  key,
}: Exclude<WorktreeRequest, { _tag: "Capabilities" }>) =>
  JSON.stringify([plugin, projectId, chatId, key])

const chooseHead = ({ owners, heads, graph }: State, bases: readonly string[], branch: string) => {
  if ([...owners.values()].some((item) => item.branch === branch)) return conflict
  const existing = heads.get(branch)
  if (existing !== undefined) return existing
  if (graph.flags.legacy && bases.length > 0) return invalid
  return graph.baseFor(bases)
}

// The first acquisition of a key chooses its base. Later leases resume the branch.
const firstCheckout = (store: State, request: Acquire, branch: string) => {
  const bases = request.bases ?? []
  const fresh = !store.heads.has(branch)
  const head = chooseHead(store, bases, branch)
  const chosen = typeof head === "string" && fresh ? head : null
  store.acquisitions.push({ agentId: request.agentId, key: request.key, bases, head: chosen })
  if (chosen !== null) store.heads.set(branch, chosen)
  return head
}

// Same rules as the host: a save of the same key, refused before any copy exists.
const restoreLease = (store: State, request: Acquire, branch: string, restore: string) => {
  const { agentId } = request
  if (!store.features.has("restore")) return invalid
  const copy = store.owners.get(agentId)
  if (copy) return copy.branch === branch ? (store.restores.get(agentId) ?? conflict) : conflict
  if ([...store.owners.values()].some((item) => item.branch === branch)) return conflict
  if (!store.heads.has(branch)) return invalid
  const plan = restorePlan(store, branch, store.currentHead(branch), restore)
  if ("_tag" in plan) return plan
  const cwd = "/virtual/trees/" + agentId
  store.owners.set(agentId, {
    id: agentId,
    branch,
    cwd,
    base: plan.target,
    change: 0,
    files: new Map(plan.files),
  })
  store.heads.set(branch, plan.target)
  store.acquisitions.push({ agentId, key: request.key, bases: request.bases ?? [], head: null })
  const reply = { _tag: "Ready", cwd, branch, head: plan.target, restored: plan.restored } as const
  store.restores.set(agentId, reply)
  return reply
}

const newCopy = (store: State, request: Acquire, branch: string): Copy | WorktreeReply => {
  const head = firstCheckout(store, request, branch)
  if (typeof head !== "string") return head
  const files = new Map(store.graph.files(head))
  const { agentId } = request
  const copy = {
    id: agentId,
    branch,
    cwd: "/virtual/trees/" + agentId,
    base: head,
    change: 0,
    files,
  }
  store.owners.set(agentId, copy)
  return copy
}

const lease = (store: State, request: Leased): WorktreeReply => {
  const branch = branchOf(request)
  const { agentId } = request
  if (request._tag === "Acquire" && request.restore !== undefined)
    return restoreLease(store, request, branch, request.restore)
  const tree =
    store.owners.get(agentId) ??
    (request._tag === "Acquire" ? newCopy(store, request, branch) : conflict)
  if ("_tag" in tree) return tree
  if (tree.branch !== branch) return conflict
  const clean = !isDirty(store, tree) && !store.ignored.has(agentId)
  if (!clean && (request._tag === "Release" || request._tag === "Preflight"))
    return { _tag: "Error", code: "Dirty" }
  if (request._tag === "Release") {
    store.owners.delete(agentId)
    store.released.push(agentId)
    return { _tag: "Released" }
  }
  return { _tag: "Ready", branch, cwd: tree.cwd, head: store.currentHead(branch) }
}

type Saving = Extract<
  WorktreeRequest,
  { _tag: "Checkpoint" | "ParkIgnored" | "InspectSaved" | "ListSaved" | "DropSaved" }
>

const savedChanges = (store: State, request: Saving, branch: string): WorktreeReply => {
  if (request._tag === "Checkpoint") return checkpointIn(store, request, branch)
  if (request._tag === "ParkIgnored") return parkIn(store, request, branch)
  if (request._tag === "InspectSaved") return inspectIn(store, request, branch)
  if (request._tag === "ListSaved") return listIn(store, branch)
  return dropIn(store, request, branch)
}

const dispatch = (
  store: State,
  request: Exclude<WorktreeRequest, { _tag: "Available" | "Capabilities" }>,
): WorktreeReply => {
  const branch = branchOf(request)
  if (request._tag === "Integrate") {
    store.integrations.push(request)
    return store.graph.integrate(store.heads.get(branch), request)
  }
  if (request._tag === "Shelve") return shelveIn(store, request, branch)
  if ("turnId" in request) return record(store, request, branch)
  if (
    request._tag === "Acquire" ||
    request._tag === "Release" ||
    request._tag === "Check" ||
    request._tag === "Preflight"
  )
    return lease(store, request)
  return savedChanges(store, request, branch)
}

const serviceFor = (
  store: State,
  authorized: (projectId: string) => boolean,
): Worktrees["Service"] => {
  const execute = (request: WorktreeRequest): WorktreeReply => {
    if (!authorized(request.projectId)) return { _tag: "Error", code: "PermissionDenied" }
    if (request._tag === "Available") return { _tag: "Available" }
    const reply =
      request._tag === "Capabilities"
        ? store.graph.flags.legacy
          ? invalid
          : ({ _tag: "Capabilities", features: [...store.features] } as const)
        : dispatch(store, request)
    // A lost reply: the operation took place but the client cannot know.
    if (!store.lost.delete(request._tag)) return reply
    return {
      _tag: "Error",
      code: readOnlyRequests.has(request._tag) ? "Unavailable" : "Unconfirmed",
    }
  }
  return { execute: (request) => Effect.sync(() => execute(request)) }
}

const accessFor = (
  authorized: Set<string>,
  accessRequests: WorktreeAccessRequest[],
  reply?: WorktreeAccessReply,
) =>
  reply === undefined
    ? {}
    : {
        requestAccess: (request: WorktreeAccessRequest) =>
          Effect.sync(() => {
            accessRequests.push(request)
            if (reply === "Available") authorized.add(request.projectId)
            return reply
          }),
      }

export const simulatedWorktrees = (
  project: string,
  initial: boolean,
  readOnly: ReadonlySet<string>,
  reply?: WorktreeAccessReply,
) => {
  const authorized = new Set(initial ? [project] : [])
  const accessRequests: WorktreeAccessRequest[] = []
  const store = state()
  const service = serviceFor(store, (id) => authorized.has(id))
  return {
    service: { ...service, ...accessFor(authorized, accessRequests, reply) },
    accessRequests: accessRequests as readonly WorktreeAccessRequest[],
    authorize: (value: boolean) => {
      if (value) authorized.add(project)
      else authorized.delete(project)
    },
    ...controlsFor(store, readOnly),
  }
}
