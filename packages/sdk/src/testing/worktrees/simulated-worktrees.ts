import { Effect } from "effect"

import type {
  WorktreeAccessReply,
  WorktreeAccessRequest,
  WorktreeReply,
  WorktreeRequest,
  Worktrees,
} from "../../worktrees/worktrees.ts"
import { history, invalid } from "./simulated-history.ts"
import { shelveControls, shelveIn, type SimulatedShelve } from "./simulated-shelve.ts"

interface Checkout {
  readonly id: string
  readonly branch: string
  readonly cwd: string
  readonly dirty: boolean
  readonly base: string
  readonly change: number
}

/** A request received by the simulated host, kept for assertions on ticket bases. */
interface SimulatedAcquisition {
  readonly agentId: string
  readonly key: string
  readonly bases: readonly string[]
  /** Head chosen for a first checkout, `null` when the key already had a branch or was refused. */
  readonly head: string | null
}

type Integrate = Extract<WorktreeRequest, { _tag: "Integrate" }>
type Acquire = Extract<WorktreeRequest, { _tag: "Acquire" }>

const needsClean = (request: WorktreeRequest) =>
  request._tag === "Release" || request._tag === "Preflight"

const checkout = (owners: Map<string, Checkout>, id: string) => {
  const tree = owners.get(id)
  if (!tree) throw new Error("Missing simulated checkout for " + id)
  return tree
}

const conflict = { _tag: "Error", code: "Conflict" } as const
const simulatedCommit = (
  request: Extract<WorktreeRequest, { _tag: "PreviewCommit" | "Commit" }>,
  tree: Checkout,
  head: string,
): WorktreeReply => {
  const { turnId, base } = request
  if (base !== tree.base || base !== head || !tree.dirty) return conflict
  const fingerprint = tree.change.toString(16).padStart(64, "0")
  if (request._tag === "Commit" && request.fingerprint !== fingerprint) return conflict
  const revision = request._tag === "Commit" ? fingerprint.slice(-40) : null
  return {
    _tag: "Ready",
    cwd: tree.cwd,
    branch: tree.branch,
    head: revision ?? head,
    commit: { base, turnId, paths: ["file.txt"], fingerprint, revision },
  }
}

const state = () => {
  const owners = new Map<string, Checkout>()
  const heads = new Map<string, string>()
  const released: string[] = []
  const acquisitions: SimulatedAcquisition[] = []
  const integrations: Integrate[] = []
  const shelves: SimulatedShelve[] = []
  const ignored = new Set<string>()
  const receipts = new Map<string, WorktreeReply>()
  const graph = history()
  const currentHead = (branch: string) => heads.get(branch) ?? graph.main.head
  const record = (
    request: Extract<WorktreeRequest, { turnId: string }>,
    branch: string,
  ): WorktreeReply => {
    const { agentId, turnId } = request
    const cwd = "/virtual/trees/" + agentId
    const head = currentHead(branch)
    const id = JSON.stringify([branch, agentId, turnId])
    if (request._tag === "CommitReceipt")
      return receipts.get(id) ?? { _tag: "Ready", cwd, branch, head, commit: null }
    const tree = owners.get(agentId)
    if (!tree || tree.branch !== branch || receipts.has(id)) return conflict
    const result = simulatedCommit(request, tree, head)
    if (result._tag === "Ready" && request._tag === "Commit") {
      receipts.set(id, result)
      graph.record(result.head, head)
      heads.set(branch, result.head)
      owners.set(agentId, { ...tree, dirty: false })
    }
    return result
  }
  return {
    owners,
    heads,
    released,
    acquisitions,
    integrations,
    shelves,
    ignored,
    graph,
    currentHead,
    record,
  }
}
type State = ReturnType<typeof state>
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

const serviceFor = (
  store: State,
  authorized: (projectId: string) => boolean,
): Worktrees["Service"] => {
  const { owners, released, currentHead, record } = store
  const lease = (
    request: Extract<WorktreeRequest, { _tag: "Acquire" | "Release" | "Check" | "Preflight" }>,
  ): WorktreeReply => {
    const branch = branchOf(request)
    const { agentId } = request
    const cwd = "/virtual/trees/" + agentId
    let tree = owners.get(agentId)
    if (!tree && request._tag === "Acquire") {
      const head = firstCheckout(store, request, branch)
      if (typeof head !== "string") return head
      tree = { id: agentId, branch, cwd, dirty: false, base: head, change: 0 }
      owners.set(agentId, tree)
    }
    if (!tree || tree.branch !== branch) return conflict
    if (tree.dirty && needsClean(request)) return { _tag: "Error", code: "Dirty" }
    if (request._tag === "Release") {
      owners.delete(agentId)
      released.push(agentId)
      return { _tag: "Released" }
    }
    return { _tag: "Ready", branch, cwd, head: currentHead(branch) }
  }
  const execute = (request: WorktreeRequest): WorktreeReply => {
    if (!authorized(request.projectId)) return { _tag: "Error", code: "PermissionDenied" }
    if (request._tag === "Available") return { _tag: "Available" }
    if (request._tag === "Integrate") {
      store.integrations.push(request)
      return store.graph.integrate(store.heads.get(branchOf(request)), request)
    }
    if (request._tag === "Shelve") return shelveIn(store, request, branchOf(request))
    if (!("agentId" in request) || request._tag === "Checkpoint" || request._tag === "ParkIgnored")
      return invalid
    return "turnId" in request ? record(request, branchOf(request)) : lease(request)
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
  let change = 0
  const store = state()
  const service = serviceFor(store, (id) => authorized.has(id))
  const { owners, heads, released, currentHead, graph } = store
  const writable = (id: string) => {
    if (readOnly.has(id)) throw new Error("Read-only worktree turn")
    return checkout(owners, id)
  }
  return {
    service: { ...service, ...accessFor(authorized, accessRequests, reply) },
    accessRequests: accessRequests as readonly WorktreeAccessRequest[],
    released: released as readonly string[],
    /** Every Acquire request with the bases it carried and the head chosen for a first checkout. */
    acquisitions: store.acquisitions as readonly SimulatedAcquisition[],
    /** Every Integrate request, accepted or not. */
    integrations: store.integrations as readonly Integrate[],
    ...shelveControls(store),
    ...graph.controls,
    active: () => [...owners.values()],
    authorize: (value: boolean) => {
      if (value) authorized.add(project)
      else authorized.delete(project)
    },
    head: (id: string) => currentHead(checkout(owners, id).branch),
    dirty: (id: string, value = true) => {
      const tree = writable(id)
      change++
      owners.set(id, { ...tree, dirty: value, change })
    },
    commit: (id: string, revision: string) => {
      const tree = writable(id)
      graph.record(revision, currentHead(tree.branch))
      heads.set(tree.branch, revision)
      owners.set(id, { ...tree, dirty: false })
    },
  }
}
