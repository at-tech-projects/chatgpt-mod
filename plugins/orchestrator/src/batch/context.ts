import type { StorageClient, AgentWorktrees } from "@chatgpt-mod/sdk"

import type { Resources } from "../agent/jobs.ts"
import type { TicketAction, TicketProgress } from "../tracking/board.ts"
import type { TicketBases, TicketCheck } from "../tracking/ticket-check.ts"
import type { BatchJournal } from "./store.ts"
export type { Work } from "./store.ts"
export type Decision = Exclude<TicketAction, "start">
export type Context = Resources &
  BatchJournal & {
    readonly usage: StorageClient["usage"]
    readonly assertTickets?: TicketCheck
    readonly bases?: TicketBases
    readonly onAssigned?: (items: readonly TicketProgress[]) => void
    readonly trees: AgentWorktrees
    readonly evidence: NonNullable<Resources["evidence"]>
    /** Tasks the project may run at once. */
    readonly concurrency: number
    /** Coordination model chosen for the project, or null for the host's automatic choice. */
    readonly coordination?: string | null
  }
