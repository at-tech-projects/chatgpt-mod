import { Effect } from "effect"

import type {
  WorktreeAccessReply,
  WorktreeAccessRequest,
  WorktreeReply,
  WorktreeRequest,
  Worktrees,
} from "../../worktrees/worktrees.ts"

interface Checkout {
  readonly id: string
  readonly branch: string
  readonly cwd: string
  readonly dirty: boolean
  readonly base: string
  readonly change: number
}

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
  const receipts = new Map<string, WorktreeReply>()
  const currentHead = (branch: string) => heads.get(branch) ?? "0".repeat(40)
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
      heads.set(branch, result.head)
      owners.set(agentId, { ...tree, dirty: false })
    }
    return result
  }
  return { owners, heads, released, currentHead, record }
}

const serviceFor = (
  store: ReturnType<typeof state>,
  authorized: (projectId: string) => boolean,
): Worktrees["Service"] => {
  const { owners, released, currentHead, record } = store
  const execute = (request: WorktreeRequest): WorktreeReply => {
    const { plugin, projectId, chatId, agentId, key } = request
    if (!authorized(projectId)) return { _tag: "Error", code: "PermissionDenied" }
    if (request._tag === "Available") return { _tag: "Available" }
    const branch = JSON.stringify([plugin, projectId, chatId, key])
    if ("turnId" in request) return record(request, branch)
    const cwd = "/virtual/trees/" + agentId
    const head = currentHead(branch)
    let tree = owners.get(agentId)
    if (!tree && request._tag === "Acquire") {
      if ([...owners.values()].some((entry) => entry.branch === branch)) return conflict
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
    return { _tag: "Ready", branch, cwd, head }
  }
  return { execute: (request) => Effect.sync(() => execute(request)) }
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
  const access =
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
  const { owners, heads, released, currentHead } = store
  const writable = (id: string) => {
    if (readOnly.has(id)) throw new Error("Read-only worktree turn")
    return checkout(owners, id)
  }
  return {
    service: { ...service, ...access },
    accessRequests: accessRequests as readonly WorktreeAccessRequest[],
    released: released as readonly string[],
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
      heads.set(tree.branch, revision)
      owners.set(id, { ...tree, dirty: false })
    },
  }
}
