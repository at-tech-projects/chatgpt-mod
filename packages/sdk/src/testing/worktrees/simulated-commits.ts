import type { WorktreeReply, WorktreeRequest } from "../../worktrees/worktrees.ts"
import { changedPaths } from "./simulated-files.ts"
import type { Copy } from "./simulated-saves.ts"
import type { State } from "./simulated-state.ts"

const conflict = { _tag: "Error", code: "Conflict" } as const

const simulatedCommit = (
  request: Extract<WorktreeRequest, { _tag: "PreviewCommit" | "Commit" }>,
  tree: Copy,
  head: string,
  paths: readonly string[],
): WorktreeReply => {
  const { turnId, base } = request
  if (base !== tree.base || base !== head || paths.length === 0) return conflict
  const fingerprint = tree.change.toString(16).padStart(64, "0")
  if (request._tag === "Commit" && request.fingerprint !== fingerprint) return conflict
  const revision = request._tag === "Commit" ? fingerprint.slice(-40) : null
  return {
    _tag: "Ready",
    cwd: tree.cwd,
    branch: tree.branch,
    head: revision ?? head,
    commit: { base, turnId, paths: paths.slice(0, 32), fingerprint, revision },
  }
}

// A commit made by the host for an agent: only the copy's changed files, on the lease's head.
export const record = (
  store: State,
  request: Extract<WorktreeRequest, { turnId: string }>,
  branch: string,
) => {
  const { agentId, turnId } = request
  const head = store.currentHead(branch)
  const id = JSON.stringify([branch, agentId, turnId])
  if (request._tag === "CommitReceipt")
    return (
      store.receipts.get(id) ?? {
        _tag: "Ready",
        cwd: "/virtual/trees/" + agentId,
        branch,
        head,
        commit: null,
      }
    )
  const tree = store.owners.get(agentId)
  if (!tree || tree.branch !== branch || store.receipts.has(id)) return conflict
  const paths = changedPaths(store.graph.files(head), tree.files)
  const result = simulatedCommit(request, tree, head, paths)
  if (result._tag === "Ready" && request._tag === "Commit") {
    store.receipts.set(id, result)
    store.graph.record(result.head, head, tree.files)
    store.heads.set(branch, result.head)
  }
  return result
}
