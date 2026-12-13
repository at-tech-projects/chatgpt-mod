import type {
  StorageClient,
  TrackerTicket,
  TrackerSource,
  SessionProtection,
  Readable,
} from "@chatgpt-mod/sdk"

import type { Target } from "../agent/target.ts"
import type { Proof } from "../progress/proof.ts"
import type { Library, Links } from "../project/catalog.ts"

export type TicketState =
  | "ready"
  | "active"
  | "waiting"
  | "blocked"
  | "paused"
  | "done"
  | "cancelled"

export interface MissionProgress {
  readonly id: string
  readonly label: string
  readonly attempt: number
  readonly state: TicketState
  readonly proof?: Proof
  readonly evidence: string
  readonly agentId?: string
  readonly jobId?: string
}

export const contributionCount = (missions: readonly MissionProgress[]) => ({
  received: missions.filter((mission) => mission.state === "done").length,
  total: missions.length,
})

export interface TicketProgress {
  readonly contributions?: ReturnType<typeof contributionCount> | undefined
  readonly visibleHistory?: readonly string[]
  readonly displayDetail?: string
  readonly stopping?: boolean
  readonly ticketVersion?: string
  readonly originalTitle?: string
  readonly missions?: readonly MissionProgress[]
  readonly id: string
  readonly phase: string
  readonly state: TicketState
  readonly agent: string | null
  readonly agentId?: string
  readonly jobId?: string
  readonly revision?: number
  readonly detail: string
  readonly steps: readonly {
    label: string
    state: TicketState
    attempt: number
    readonly proof?: Proof
    agentId?: string
    jobId?: string
    evidence: string
  }[]
  readonly history: readonly string[]
}

export interface TrackingView {
  readonly library?: Library
  readonly projectId: string
  readonly project: string
  readonly source: TrackerSource
  readonly tickets: readonly TrackerTicket[]
  readonly progress: readonly TicketProgress[]
  readonly selected: string | null
  readonly protectedSession: SessionProtection | null
  readonly worktreesAvailable?: boolean
  readonly busy: boolean
  readonly error: string
  readonly more: boolean
  readonly concurrency: number
  readonly specialists?: number
  readonly summary: string
}

export type TicketAction = "start" | "pause" | "resume" | "stop" | "approve" | "correct" | "steer"

export interface Board {
  readonly view: Readable<TrackingView>
  readonly select: (id: string | null) => void
  readonly openAgent?: (ticketId: string, missionId?: string) => void
  readonly refresh: () => void
  readonly loadMore: () => void
  readonly projectOnly?: boolean
  readonly storage?: StorageClient
  readonly resolveSave?: (ticket: TrackerTicket | null) => void
  readonly archive?: (ticket: TrackerTicket, hidden: boolean) => void
  readonly create: (title: string, body: string, links?: Links) => void
  readonly update: (ticket: TrackerTicket, links?: Links) => void
  readonly configure: (source: TrackerSource, concurrency: number, specialists?: number) => void
  readonly protect: () => void
  readonly localGuard?: {
    readonly create: (maxConcurrentThreads?: number) => void
    readonly resume: () => void
  }
  readonly act: (
    id: string,
    action: TicketAction,
    note?: string,
    missionId?: string,
    target?: Target,
  ) => void
  readonly startBatch: (ids: readonly string[]) => void
  readonly insertSummary: () => void
}

export const canDelegate = (status: SessionProtection | null) =>
  status?.status === "protected" || status?.status === "guarded"

export const agentProgress = (
  progress: TicketProgress,
  missionId?: string,
): TicketProgress | undefined => {
  if (missionId === undefined) return progress
  const mission = progress.missions?.find((item) => item.id === missionId)
  if (!mission || mission.agentId === undefined || mission.jobId === undefined) return
  return {
    ...progress,
    phase: mission.label,
    agent: mission.label,
    agentId: mission.agentId,
    jobId: mission.jobId,
    steps: [mission],
  }
}

export const hasAssignment = (item: TicketProgress, id?: string) =>
  (item.agentId !== undefined && (id === undefined || item.agentId === id)) ||
  item.missions?.some(
    (mission) => mission.state === "active" && (id === undefined || mission.agentId === id),
  ) === true
