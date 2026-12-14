import type { ShelvedChanges, WorktreeReply, WorktreeRequest } from "../../worktrees/worktrees.ts"
import { invalid, stableId } from "./simulated-history.ts"

type Shelve = Extract<WorktreeRequest, { _tag: "Shelve" }>
interface Copy {
  readonly branch: string
  readonly dirty: boolean
  readonly change: number
}

/** A Shelve request received by the simulated host and the changes it saved, if any. */
export interface SimulatedShelve {
  readonly agentId: string
  readonly key: string
  readonly saved: ShelvedChanges | null
}

export interface ShelveState<C extends Copy> {
  readonly owners: Map<string, C>
  readonly shelves: SimulatedShelve[]
  readonly ignored: Set<string>
  readonly currentHead: (branch: string) => string
  readonly graph: {
    readonly flags: { readonly legacy: boolean }
    readonly record: (revision: string, parent: string) => void
  }
}

// Same order as the host. Ignored files refuse before anything is saved or cleaned.
export const shelveIn = <C extends Copy>(
  state: ShelveState<C>,
  request: Shelve,
  branch: string,
): WorktreeReply => {
  const { owners, shelves, ignored, currentHead, graph } = state
  const { agentId, key } = request
  if (graph.flags.legacy) return invalid
  const tree = owners.get(agentId)
  if (!tree || tree.branch !== branch) return { _tag: "Error", code: "Conflict" }
  if (!tree.dirty) {
    shelves.push({ agentId, key, saved: null })
    return { _tag: "Shelved", saved: null }
  }
  if (ignored.has(agentId)) return { _tag: "Error", code: "Dirty" }
  const base = currentHead(branch)
  const revision = stableId("saved", base, String(tree.change))
  graph.record(revision, base)
  owners.set(agentId, { ...tree, dirty: false })
  const ref = "refs/codex-mod/saved/simulated/" + revision.slice(0, 16)
  const saved = { revision, base, ref, paths: ["file.txt"], total: 1 }
  shelves.push({ agentId, key, saved })
  return { _tag: "Shelved", saved }
}

export const shelveControls = (state: Pick<ShelveState<Copy>, "shelves" | "ignored">) => ({
  /** Every Shelve request with the changes it saved. */
  shelves: state.shelves as readonly SimulatedShelve[],
  /** Leave files ignored by Git in this agent's copy. Shelve then answers Dirty. */
  ignoredFiles: (id: string, value = true) => {
    if (value) state.ignored.add(id)
    else state.ignored.delete(id)
  },
})
