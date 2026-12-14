import type { WorktreeFeature, WorktreeReply, WorktreeRequest } from "../../worktrees/worktrees.ts"
import { history } from "./simulated-history.ts"
import type { Copy, SaveState, SimulatedShelve } from "./simulated-saves.ts"

/** A request received by the simulated host, kept for assertions on ticket bases. */
export interface SimulatedAcquisition {
  readonly agentId: string
  readonly key: string
  readonly bases: readonly string[]
  /** Head chosen for a first checkout, `null` when the key already had a branch or was refused. */
  readonly head: string | null
}

type Integrate = Extract<WorktreeRequest, { _tag: "Integrate" }>
export const allFeatures: readonly WorktreeFeature[] = [
  "restore",
  "checkpoint",
  "saved-changes",
  "park-ignored",
]
export const state = () => {
  const owners = new Map<string, Copy>()
  const heads = new Map<string, string>()
  const graph = history()
  const currentHead = (branch: string) => heads.get(branch) ?? graph.main.head
  return {
    owners,
    heads,
    graph,
    currentHead,
    released: [] as string[],
    acquisitions: [] as SimulatedAcquisition[],
    integrations: [] as Integrate[],
    shelves: [] as SimulatedShelve[],
    checkpoints: [] as SaveState["checkpoints"],
    parked: [] as SaveState["parked"],
    dropped: [] as string[],
    ignored: new Set<string>(),
    saves: new Map() as SaveState["saves"],
    repeats: new Map() as SaveState["repeats"],
    features: new Set(allFeatures),
    receipts: new Map<string, WorktreeReply>(),
    restores: new Map<string, WorktreeReply>(),
    lost: new Set<string>(),
    counter: { change: 0 },
  }
}
export type State = ReturnType<typeof state>
