import {
  type ApprovalRecord,
  type ApprovalRequest,
  type Approvals,
  Conversation,
  makeApprovalEngine,
  type Notice,
  type Notifications,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { type Answer, readApproval } from "./approval-requests.ts"
import type { ConversationCore } from "./conversation.ts"
import type { Traffic } from "./traffic.ts"

/** Longest wait for plugins before a request goes to Codex's own approval card. */
const APPROVAL_TIMEOUT = "3 seconds"

const VERBS: Readonly<Record<Answer, string>> = {
  allow: "approuvée",
  "allow-session": "approuvée pour la session",
  deny: "refusée",
  cancel: "refusée, tour annulé",
}

const KINDS: Readonly<Record<ApprovalRequest["kind"], string>> = {
  command: "Commande",
  "file-change": "Modification de fichiers",
  permissions: "Demande de permissions",
}

/** What the user sees when a plugin answered in their place. */
const notice = (record: ApprovalRecord, answer: Answer): Notice => ({
  title: `${KINDS[record.request.kind]} ${VERBS[answer]} par ${record.decidedBy ?? "?"}`,
  description:
    record.note === null ? record.request.summary : `${record.request.summary} — ${record.note}`,
  tone: answer === "allow" || answer === "allow-session" ? "info" : "warning",
})

interface ApprovalDeps {
  readonly traffic: Traffic
  readonly conversation: ConversationCore
  readonly notifications: Notifications["Service"]
  /** Global switch (core setting): plugins may approve. */
  readonly autoApprove: () => boolean
  /** This build has a page → main sender to answer with. */
  readonly canAnswer: boolean
}

type Engine = ReturnType<typeof makeApprovalEngine>

/** Asks the plugins; sends their answer when there is one (true) or leaves it to Codex (false). */
const settleWith =
  (deps: ApprovalDeps, engine: Engine) =>
  (id: string | number, request: ApprovalRequest, answer: (outcome: Answer) => unknown) =>
    Effect.gen(function* () {
      const record = yield* engine.decide(request)
      const outcome = record.outcome
      if (outcome === "ask") return false
      const sent = yield* deps.traffic.respond(id, request.chatId, answer(outcome)).pipe(
        Effect.as(true),
        Effect.catch((error) =>
          Effect.logWarning(`[chatgpt-mod] approval answer not sent: ${error.message}`).pipe(
            Effect.as(false),
          ),
        ),
      )
      if (!sent) return false
      yield* Effect.logInfo(
        `[chatgpt-mod] ${request.kind} "${request.summary}": ${outcome} by ${record.decidedBy ?? "?"}`,
      )
      yield* deps.notifications.show(notice(record, outcome))
      return true
    })

/**
 * Approval requests from the server: observed by every plugin (ApprovalRequested), answered by
 * plugin handlers when they agree before the delay, otherwise handed to Codex unchanged.
 */
export const makeApprovals = (deps: ApprovalDeps) =>
  Effect.gen(function* () {
    const engine = makeApprovalEngine({ timeout: APPROVAL_TIMEOUT, autoApprove: deps.autoApprove })
    const context = yield* Effect.context()
    const settle = settleWith(deps, engine)
    let seen = 0
    yield* deps.traffic.gate((held) => {
      const read = readApproval(held, deps.conversation)
      if (read === undefined) return
      seen += 1
      const { info, answer } = read
      deps.conversation.emit(Conversation.ApprovalRequested, info)
      if (answer === undefined || info.kind === "user-input") return
      if (!deps.canAnswer || !engine.hasHandlers()) return
      return Effect.runPromiseWith(context)(settle(held.id, info, answer))
    })
    const service: Approvals["Service"] = {
      register: deps.canAnswer
        ? engine.service.register
        : () =>
            Effect.succeed({
              _tag: "Unsupported",
              reason: "this Codex build cannot answer approvals",
            }),
      log: engine.service.log,
    }
    /** Internal: approval requests decoded since the core started (conformance probe). */
    return { ...service, seen: () => seen }
  })
