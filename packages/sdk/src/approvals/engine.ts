import { Cause, Clock, type Duration, Effect, Option } from "effect"

import { writable } from "../reactivity/readable.ts"
import type {
  ApprovalDecision,
  ApprovalHandler,
  ApprovalOutcome,
  ApprovalRecord,
  ApprovalRequest,
  Approvals,
  ApprovalVote,
} from "./approvals.ts"

/** Most restrictive wins: cancel > deny > allow once > allow for the session > ask. */
const RANK: Readonly<Record<ApprovalOutcome, number>> = {
  ask: 0,
  "allow-session": 1,
  allow: 2,
  deny: 3,
  cancel: 4,
}
const MAX_LOG = 100

const outcomeOf = (request: ApprovalRequest, decision: ApprovalDecision): ApprovalOutcome => {
  switch (decision._tag) {
    case "Allow":
      return decision.scope === "session" ? "allow-session" : "allow"
    case "Deny":
      return "deny"
    case "Cancel":
      return request.kind === "permissions" ? "deny" : "cancel"
    case "Ask":
      return "ask"
  }
}

const noteOf = (decision: ApprovalDecision) => (decision._tag === "Ask" ? null : decision.note)

const isAllow = (outcome: ApprovalOutcome) => outcome === "allow" || outcome === "allow-session"

/** Applied outcome of the votes; approvals count as ask when auto-approval is off. */
const combine = (
  votes: ReadonlyArray<ApprovalVote>,
  autoApprove: boolean,
): Pick<ApprovalRecord, "outcome" | "decidedBy" | "note"> => {
  const counted = votes.filter((vote) => autoApprove || !isAllow(vote.outcome))
  const [first, ...rest] = counted
  const none: ApprovalVote = { plugin: "", outcome: "ask", note: null }
  const winner = rest.reduce(
    (best, vote) => (RANK[vote.outcome] > RANK[best.outcome] ? vote : best),
    first ?? none,
  )
  if (winner.outcome !== "ask") {
    return { outcome: winner.outcome, decidedBy: winner.plugin, note: winner.note }
  }
  const muted = votes.some((vote) => isAllow(vote.outcome))
  return { outcome: "ask", decidedBy: null, note: muted ? "auto-approval disabled" : null }
}

export interface ApprovalEngineOptions {
  /** Longest wait for plugins before Codex's own card is shown. */
  readonly timeout: Duration.Input
  /** Global switch: when false, plugin approvals go to the user (denials still apply). */
  readonly autoApprove: () => boolean
}

interface Registered {
  readonly plugin: string
  readonly handle: ApprovalHandler
}

const vote = (entry: Registered, request: ApprovalRequest, timeout: Duration.Input) =>
  Effect.tryPromise(() => entry.handle(request)).pipe(
    Effect.timeoutOption(timeout),
    Effect.map(
      Option.match({
        onNone: () => ({ outcome: "ask" as const, note: "no answer in time" }),
        onSome: (decision) => ({ outcome: outcomeOf(request, decision), note: noteOf(decision) }),
      }),
    ),
    Effect.catchCause((cause) =>
      Effect.logWarning(
        `[chatgpt-mod] approval handler of ${entry.plugin} failed`,
        Cause.pretty(cause),
      ).pipe(Effect.as({ outcome: "ask" as const, note: "handler failed" })),
    ),
    Effect.map((result): ApprovalVote => ({ plugin: entry.plugin, ...result })),
  )

/**
 * Registry of approval handlers and their arbitration, shared by the core and the test kit:
 * every handler is asked at once, one that fails or misses the delay counts as ask, and the
 * most restrictive answer wins whatever the plugin order (docs/adr/0018).
 */
export const makeApprovalEngine = (options: ApprovalEngineOptions) => {
  const handlers: Array<Registered> = []
  const log = writable<ReadonlyArray<ApprovalRecord>>([])
  const decide = (request: ApprovalRequest) =>
    Effect.gen(function* () {
      const votes = yield* Effect.forEach(
        [...handlers],
        (entry) => vote(entry, request, options.timeout),
        { concurrency: "unbounded" },
      )
      const at = yield* Clock.currentTimeMillis
      const record: ApprovalRecord = {
        request,
        ...combine(votes, options.autoApprove()),
        votes,
        at,
      }
      if (votes.length > 0) log.set([record, ...log.get()].slice(0, MAX_LOG))
      return record
    })
  const service: Approvals["Service"] = {
    register: (plugin, handle) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const entry = { plugin, handle }
          handlers.push(entry)
          return entry
        }),
        (entry) => Effect.sync(() => handlers.splice(handlers.indexOf(entry), 1)),
      ).pipe(Effect.as({ _tag: "Supported" } as const)),
    log,
  }
  return { service, decide, hasHandlers: () => handlers.length > 0 }
}
