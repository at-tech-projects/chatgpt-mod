import {
  AGENT_PROVISION_PROMPT,
  type AgentRequestOptions,
  type AppServer,
  type SessionError,
  type Sessions,
  type SessionThread,
  type SessionTurn,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schedule, Schema } from "effect"

import {
  coordinationModels,
  type Memory,
  name,
  RememberCoordination,
  SaveDispatch,
  type Send,
  unavailable,
} from "./coordination-models.ts"
import { ChooseChannel, type DispatchChannel } from "./dispatch-channel.ts"
import { dispatchInput } from "./dispatch.ts"
import { Empty, toTurn, TurnPage } from "./protocol.ts"
import { closedMode, newRequestToken, requestMode } from "./root-instructions.ts"

type Server = AppServer["Service"]
type Service = Sessions["Service"]
type Saved = (
  id: string,
) => Effect.Effect<
  { readonly coordination?: string; readonly channel?: Memory["channel"] } | undefined,
  SessionError
>

// A proxy can turn the orphan tool output into user text, which the root must refuse. The turn
// also carries the request with a fresh token in its developer instructions. Codex fixes them
// when the turn starts, so closing right after turn/start only affects later turns. The close
// restores the work model (unless the user changed it meanwhile) and the root's normal rules,
// for roots created before the current rules too. The effort stays the parent's own.
const closeRequest = (
  server: Server,
  read: Service["read"],
  threadId: string,
  selected: string,
  original: string,
  effort: string | null,
) =>
  Effect.gen(function* () {
    const current = (yield* Effect.option(read(threadId))).pipe(
      Option.map((thread) => thread.model),
      Option.getOrNull,
    )
    const model = current === null || current === selected ? original : current
    const result = yield* server.request("thread/settings/update", {
      threadId,
      model,
      collaborationMode: closedMode(model, effort),
    })
    yield* Schema.decodeUnknownEffect(Empty)(result)
  }).pipe(
    Effect.mapError(() =>
      unavailable(
        "Fermeture de la demande de coordination non confirmée. Vérifiez le parent avant tout nouvel envoi.",
      ),
    ),
  )

const decodeTurns = Schema.decodeUnknownEffect(TurnPage)
// The request may not be listed yet. An empty turn has produced nothing either.
const onlyRequest = (turn: SessionTurn) =>
  turn.items.every((item) => item.kind === "agent-dispatch")
// Until Codex saves a new turn, its history can show it interrupted with no end, like the SDK's
// provisional turns. The first turn of a new root makes this visible.
const unsaved = (turn: SessionTurn) => turn.status === "interrupted" && turn.completedAt === null

// Some providers reject the dispatch tool output before producing anything. The CLI then fails
// the turn with only that output, or with no item at all without it. Any other item, or the end of the turn, proves it went further.
const outcome = (server: Server, threadId: string, turnId: string) =>
  server
    .request("thread/turns/list", { threadId, limit: 1, sortDirection: "desc", itemsView: "full" })
    .pipe(
      Effect.flatMap(decodeTurns),
      Effect.map(({ data: [raw] }) => {
        // The history can still show the previous turn right after turn/start.
        if (raw === undefined || raw.id !== turnId) return "pending" as const
        const turn = toTurn(raw)
        if (turn.status === "failed" && onlyRequest(turn)) return "failed" as const
        const waiting = turn.status === "inProgress" || unsaved(turn)
        return waiting && onlyRequest(turn) ? "pending" : "proceeding"
      }),
      // Right after turn/start, the history of a new root can fail to load until Codex saves it.
      Effect.orElseSucceed(() => "pending" as const),
      Effect.repeat({
        schedule: Schedule.spaced("150 millis"),
        until: (state) => state !== "pending",
      }),
      Effect.timeoutOrElse({ duration: "20 seconds", orElse: () => Effect.succeed("unknown") }),
    )

const memoryOf = (saved: Saved | undefined, id: string) =>
  saved === undefined
    ? Effect.succeed(null)
    : saved(id).pipe(
        Effect.map((receipt) => receipt ?? null),
        Effect.orElseSucceed(() => null),
      )

interface Attempt {
  readonly model: string
  readonly channel: DispatchChannel
}
type Dispatch = (attempt: Attempt) => Effect.Effect<SessionTurn, SessionError>

// Without the tool output, the request travels only in the developer instructions of the turn,
// for providers that reject an output without call_id. The empty input adds no user message.
const inputFor = (channel: DispatchChannel) =>
  channel === "output" ? dispatchInput : { input: [] }

// After a failure before any output: the same model without the tool output when the first
// attempt carried it, then, for the automatic choice only, the next visible v1 model.
const renewals = (first: Attempt, next: string | undefined): Attempt[] => [
  ...(first.channel === "output" ? [{ model: first.model, channel: "instructions" as const }] : []),
  ...(next === undefined ? [] : [{ model: next, channel: "instructions" as const }]),
]

// Codex keeps a rejected tool output in the history, and such a provider then rejects every
// later request of the root, user turns included. The failed turn is still the last one: remove
// it before renewing. Without this method, the renewal reveals whether the history still fails.
const withdraw = (server: Server, threadId: string, beforeTurnId: string) =>
  server.request("thread/revert", { threadId, beforeTurnId }).pipe(
    Effect.asVoid,
    Effect.catch(() => Effect.logWarning("Could not remove the rejected coordination turn.")),
  )

const renew = (
  server: Server,
  id: string,
  check: Effect.Effect<boolean, SessionError>,
  dispatch: Dispatch,
  first: Attempt,
  next: string | undefined,
) =>
  Effect.gen(function* () {
    let used = first
    let turn = yield* dispatch(first)
    for (const attempt of renewals(first, next)) {
      if ((yield* outcome(server, id, turn.id)) !== "failed") break
      if (used.channel === "output") yield* withdraw(server, id, turn.id)
      if (!(yield* check)) return yield* unavailable("Contrôle local non confirmé.")
      used = attempt
      turn = yield* dispatch(attempt)
    }
    const kept = used !== first && (yield* outcome(server, id, turn.id)) === "proceeding"
    return { turn, used, kept }
  })

// Only what changed is remembered: the channel, the model or both.
const remember = (parent: SessionThread, first: Attempt, used: Attempt) =>
  Effect.flatMap(RememberCoordination, (save) =>
    save(parent, {
      ...(used.channel !== first.channel && { channel: "instructions" as const }),
      ...(used.model !== first.model && { model: used.model }),
    }),
  )

// An explicit model must still be visible. Otherwise the remembered model, then the current one.
// The remembered channel wins. Otherwise the parent's provider decides before any attempt.
const choose = (
  server: Server,
  parent: SessionThread,
  original: string,
  explicit: string | undefined,
  memory: Effect.Success<ReturnType<typeof memoryOf>>,
) =>
  Effect.gen(function* () {
    const preferred = explicit ?? memory?.coordination ?? null
    const { model, alternatives } = yield* coordinationModels(server, original, preferred)
    if (explicit !== undefined && model !== explicit)
      return yield* unavailable(
        "Le modèle de coordination choisi n’est plus disponible. Aucune demande d’agent envoyée.",
      )
    const channel =
      memory?.channel ?? (yield* Effect.flatMap(ChooseChannel, (rule) => rule(server, parent)))
    const first: Attempt = { model, channel }
    const next = explicit === undefined ? alternatives.find((m) => m !== model) : undefined
    return { first, next }
  })

/**
 * The first attempt carries the tool output only for the built-in OpenAI provider. A turn that
 * fails before any output is renewed without the tool output, then with the next visible v1
 * model in automatic mode. The parent keeps what worked. An explicit model is never replaced.
 */
export const provisionAgent =
  (
    server: Server,
    read: Service["read"],
    send: Send,
    verify: (parent: SessionThread) => Effect.Effect<boolean>,
    saved?: Saved,
  ): Service["requestAgent"] =>
  (id, options?: AgentRequestOptions) =>
    Effect.gen(function* () {
      const parent = yield* read(id)
      const original = parent.model
      if (!Schema.is(name)(original)) return yield* unavailable("Modèle du parent non confirmé.")
      const memory = yield* memoryOf(saved, id)
      const { first, next } = yield* choose(
        server,
        parent,
        original,
        options?.coordinationModel,
        memory,
      )
      if (!(yield* verify(parent))) return yield* unavailable("Contrôle local non confirmé.")
      const effort = parent.reasoningEffort ?? null
      const dispatch: Dispatch = ({ model: selected, channel }) =>
        Effect.suspend(() =>
          send(
            id,
            AGENT_PROVISION_PROMPT,
            { model: selected },
            {
              ...inputFor(channel),
              approvalPolicy: "never",
              sandboxPolicy: { type: "readOnly", networkAccess: false },
              collaborationMode: requestMode(selected, effort, newRequestToken()),
            },
          ),
        ).pipe(Effect.onExit(() => closeRequest(server, read, id, selected, original, effort)))
      const check = Effect.flatMap(read(id), verify)
      const { turn, used, kept } = yield* renew(server, id, check, dispatch, first, next)
      if (kept) yield* remember(parent, first, used)
      if (used.model !== original) {
        const save = yield* SaveDispatch
        yield* save(parent, { turnId: turn.id, workModel: original, coordinationModel: used.model })
      }
      return turn
    })
