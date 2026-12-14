import { trackerSourceKey } from "@chatgpt-mod/sdk"
import type {
  StorageClient,
  TrackerTicket,
  TrackerSource,
  SessionError,
  SessionProtection,
  Readable,
  SavedChangesView,
} from "@chatgpt-mod/sdk"
import type { Effect } from "effect"

import type { Target } from "../agent/target.ts"
import type { Proof } from "../progress/proof.ts"
import type { Library, Links } from "../project/catalog.ts"
import type { Investigation } from "../refinement/investigation.ts"
import type { RefinementEdit } from "../refinement/state.ts"
import type { ProjectPolicies } from "./preferences.ts"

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

export const keepScope =
  "Conserver le périmètre actuel. Poursuivre la mission sans cette extension."
export interface AgentQuestion {
  readonly taskId: string
  readonly agentId: string
  readonly jobId: string
  readonly attempt: number
  readonly question: string
  readonly context: string
  readonly scopeChange: boolean
  readonly dialogue?: readonly { prompt: string; reply: string }[]
  readonly discussing?: boolean
}

/** One save of a ticket as shown on its card. */
export interface SaveRow {
  readonly revision: string
  readonly attempt: number
  readonly paths: readonly string[]
  readonly total: number
  readonly state: "pending" | "restored" | "discarded" | "agent" | "leftover" | "dropped"
  readonly next?: number
  readonly restored?: {
    readonly merged: boolean
    readonly total: number
    readonly skipped: readonly string[]
    readonly skippedTotal: number
  }
  /** Restored files that the next accepted commit no longer contains. */
  readonly removed?: readonly string[]
  /** Saves the next development attempt still has to settle. */
  readonly pending?: true
  /** The choice proposed by default, null when the person must choose. */
  readonly choice?: "restore" | null
}

export interface TicketProgress {
  readonly answers?: readonly { jobId: string; agentId: string; answer: string }[]
  readonly questions?: readonly AgentQuestion[]
  readonly approval?: ProjectPolicies["approval"]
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
  /** Branch of the main checkout fast-forwarded to the reviewed revision. */
  readonly integrated?: { readonly branch: string; readonly head: string }
  /** Uncommitted changes saved by the host for this ticket, oldest first. */
  readonly saves?: readonly SaveRow[]
  /** Files ignored by Git moved out of a copy. */
  readonly parked?: readonly {
    readonly attempt: number
    readonly path: string
    readonly entries: readonly string[]
    readonly total: number
  }[]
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

export const approvalKey = (source: TrackerSource, ticket: TrackerTicket) =>
  JSON.stringify([trackerSourceKey(source), ticket.id, ticket.version])
export interface TrackingView extends Partial<ProjectPolicies> {
  readonly approvals?: ReadonlyMap<string, ProjectPolicies["approval"]>
  /** Tickets of the launch in progress. */
  readonly launching?: readonly string[]
  /** Tickets whose launch waits for the one in progress, in request order. */
  readonly queued?: readonly string[]
  readonly investigation?: Investigation | null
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

/** A launch is running or waiting. A new launch request joins the queue. */
const launchOpen = ({ launching, queued }: TrackingView) =>
  (launching?.length ?? 0) > 0 || (queued?.length ?? 0) > 0
export const acceptsLaunch = (view: TrackingView) => !view.busy || launchOpen(view)
export const launchPending = ({ launching, queued }: TrackingView, id: string) =>
  launching?.includes(id) === true || queued?.includes(id) === true

export type TicketAction =
  | "start"
  | "pause"
  | "resume"
  | "stop"
  | "approve"
  | "reviewed"
  | "discuss"
  | "answer"
  | "correct"
  | "steer"
  | "integrate"
  /** Relaunch after a failed development and take its saved changes. */
  | "restoreSaved"
  /** Relaunch without the saved changes. */
  | "discardSaved"
  /** Relaunch and let the agent reconcile the saved changes itself. */
  | "delegateSaved"
  /** Remove a save on explicit request. The note carries its revision. */
  | "dropSaved"

export interface Board {
  readonly view: Readable<TrackingView>
  readonly select: (id: string | null) => void
  readonly openAgent?: (ticketId: string, missionId?: string) => void
  readonly refresh: () => void
  readonly loadMore: () => void
  readonly projectOnly?: boolean
  readonly storage?: StorageClient
  readonly setApproval?: (
    ticket: TrackerTicket,
    approval: ProjectPolicies["approval"] | null,
  ) => void
  readonly explore?: (question: string) => void
  readonly createRefinement?: (revision: number, edit?: RefinementEdit) => void
  readonly resolveSave?: (ticket: TrackerTicket | null) => void
  readonly archive?: (ticket: TrackerTicket, hidden: boolean) => void
  readonly create: (title: string, body: string, links?: Links) => void
  readonly update: (ticket: TrackerTicket, links?: Links) => void
  readonly configure: (
    source: TrackerSource,
    concurrency: number,
    specialists?: number,
    policies?: ProjectPolicies,
  ) => void
  readonly protect: () => void
  /** Visible coordination models for the project settings. Absent on an older host. */
  readonly coordinationModels?: Effect.Effect<readonly string[], SessionError>
  /** Read-only view of a save of a ticket in this chat. Absent outside a chat. */
  readonly inspectSaved?: (
    ticketId: string,
    revision: string,
  ) => Effect.Effect<SavedChangesView, string>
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
  readonly insertNeed?: (text: string) => void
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
    // A question can put the ticket on hold while another specialist is still working.
    state: progress.state === "waiting" && mission.state === "active" ? "active" : progress.state,
    phase: mission.label,
    agent: mission.label,
    agentId: mission.agentId,
    jobId: mission.jobId,
    steps: [mission],
  }
}

export const hasAssignment = (item: TicketProgress, id?: string) =>
  item.questions?.some((q) => id === undefined || q.agentId === id) === true ||
  (item.agentId !== undefined && (id === undefined || item.agentId === id)) ||
  item.missions?.some(
    (mission) => mission.state === "active" && (id === undefined || mission.agentId === id),
  ) === true
