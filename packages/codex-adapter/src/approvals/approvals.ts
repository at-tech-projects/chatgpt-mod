import {
  type ApprovalRecord,
  type ApprovalRequest,
  type Approvals,
  Conversation,
  makeApprovalEngine,
  type Notice,
  type Notifications,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import type { ConversationCore } from "../chat/conversation.ts"
import type { ServerRequest } from "../profiles.ts"
import type { Traffic } from "../traffic/channel.ts"
import type { RpcCalls } from "../traffic/rpc-port.ts"
import { type Answer, readApproval } from "./requests.ts"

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
  readonly rpc: RpcCalls
  /** Server requests carried by a call of the main process (profile.rpc.serverRequests). */
  readonly serverRequests: (args: ReadonlyArray<unknown>) => ReadonlyArray<ServerRequest>
  readonly conversation: ConversationCore
  readonly notifications: Notifications["Service"]
  /** Global switch (core setting): plugins may approve. */
  readonly autoApprove: () => boolean
  /** This build has a page → main sender to answer with. */
  readonly canAnswer: boolean
}

type Engine = ReturnType<typeof makeApprovalEngine>

const Resolved = Schema.Struct({
  threadId: Schema.String,
  requestId: Schema.Union([Schema.String, Schema.Finite]),
})

const key = (threadId: string, id: string | number) => `${threadId}/${String(id)}`

const isServerRequest = (value: unknown): value is ServerRequest =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "method") === "string" &&
  ["string", "number"].includes(typeof Reflect.get(value, "id"))

/**
 * Requests seen once whatever the path (window message or state pushed over RPC, repeated on
 * each push), and those already answered (serverRequest/resolved), by the user or another window.
 */
const makeTracker = (traffic: Traffic) =>
  Effect.gen(function* () {
    const handled = new Set<string>()
    const resolved = new Set<string>()
    yield* traffic.notifications((method, params) => {
      if (method !== "serverRequest/resolved") return
      const done = Option.getOrUndefined(Schema.decodeUnknownOption(Resolved)(params))
      if (done !== undefined) resolved.add(key(done.threadId, done.requestId))
    })
    return {
      /** True the first time a request is seen. */
      first: (threadId: string, id: string | number) => {
        const entry = key(threadId, id)
        if (handled.has(entry) || resolved.has(entry)) return false
        handled.add(entry)
        return true
      },
      resolved: (threadId: string, id: string | number) => resolved.has(key(threadId, id)),
    }
  })

/**
 * Asks the plugins; sends their answer when there is one and the request is still pending
 * (true), or leaves it to Codex (false).
 */
const settleWith =
  (
    deps: ApprovalDeps,
    engine: Engine,
    pending: (threadId: string, id: string | number) => boolean,
  ) =>
  (id: string | number, request: ApprovalRequest, answer: (outcome: Answer) => unknown) =>
    Effect.gen(function* () {
      const record = yield* engine.decide(request)
      const outcome = record.outcome
      if (outcome === "ask" || !pending(request.chatId, id)) return false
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
 * plugin handlers when they agree before the delay, otherwise left to Codex. The request reaches
 * the page either in the chat state the main process pushes over RPC (26.1201) or as a window
 * message; the app shows its card at once in both cases, and a plugin's answer resolves it.
 */
export const makeApprovals = (deps: ApprovalDeps) =>
  Effect.gen(function* () {
    const engine = makeApprovalEngine({ timeout: APPROVAL_TIMEOUT, autoApprove: deps.autoApprove })
    const context = yield* Effect.context()
    const tracker = yield* makeTracker(deps.traffic)
    const settle = settleWith(deps, engine, (threadId, id) => !tracker.resolved(threadId, id))
    let seen = 0
    const consider = (request: ServerRequest) => {
      const read = readApproval(request, deps.conversation)
      if (read === undefined || !tracker.first(read.info.chatId, request.id)) return
      seen += 1
      const { info, answer } = read
      deps.conversation.emit(Conversation.ApprovalRequested, info)
      if (answer === undefined || info.kind === "user-input") return
      if (!deps.canAnswer || !engine.hasHandlers()) return
      Effect.runForkWith(context)(settle(request.id, info, answer))
    }
    yield* deps.traffic.serverRequests((_method, request) => {
      if (isServerRequest(request)) consider(request)
    })
    yield* deps.rpc.incoming((args) => {
      for (const request of deps.serverRequests(args)) consider(request)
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
