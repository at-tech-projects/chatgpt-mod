import {
  AGENT_PROVISION_PROMPT,
  type AgentRequestOptions,
  type AppServer,
  type SessionError,
  type Sessions,
  type SessionThread,
  type SessionTurn,
} from "@chatgpt-mod/sdk"
import { Effect, Schedule, Schema } from "effect"

import {
  coordinationModels,
  name,
  RememberCoordination,
  restoreModel,
  SaveDispatch,
  type Send,
  unavailable,
} from "./coordination-models.ts"
import { dispatchInput } from "./dispatch.ts"
import { rootTurnInstructions } from "./guard-config.ts"
import { toTurn, TurnPage } from "./protocol.ts"

type Server = AppServer["Service"]
type Service = Sessions["Service"]
type Saved = (
  id: string,
) => Effect.Effect<{ readonly coordination?: string } | undefined, SessionError>

// Pending subagent notifications reach the model in this turn. Per-turn instructions also update
// roots created before the current rules, and Codex keeps them for the following turns.
// The effort stays the parent's own. restoreModel then covers the persisted model.
const coordinationMode = (model: string, effort: string | null) => ({
  collaborationMode: {
    mode: "default",
    settings: { model, reasoning_effort: effort, developer_instructions: rootTurnInstructions },
  },
})

const decodeTurns = Schema.decodeUnknownEffect(TurnPage)
// The request may not be listed yet. An empty turn has produced nothing either.
const onlyRequest = (turn: SessionTurn) =>
  turn.items.every((item) => item.kind === "agent-dispatch")

// Some providers reject the dispatch tool output before producing anything. The CLI then fails
// the turn with only that output. Any other item, or the end of the turn, proves it went further.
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
        return turn.status === "inProgress" && onlyRequest(turn) ? "pending" : "proceeding"
      }),
      Effect.repeat({
        schedule: Schedule.spaced("150 millis"),
        until: (state) => state !== "pending",
      }),
      Effect.timeoutOrElse({ duration: "20 seconds", orElse: () => Effect.succeed("unknown") }),
      Effect.orElseSucceed(() => "unknown" as const),
    )

const remembered = (saved: Saved | undefined, id: string) =>
  saved === undefined
    ? Effect.succeed(null)
    : saved(id).pipe(
        Effect.map((receipt) => receipt?.coordination ?? null),
        Effect.orElseSucceed(() => null),
      )

type Dispatch = (model: string) => Effect.Effect<SessionTurn, SessionError>

// A single renewal with the next model, only after a failure before any output.
const renew = (
  server: Server,
  id: string,
  check: Effect.Effect<boolean, SessionError>,
  dispatch: Dispatch,
  first: SessionTurn,
  next: string | undefined,
) =>
  Effect.gen(function* () {
    if (next === undefined || (yield* outcome(server, id, first.id)) !== "failed")
      return { turn: first, fallback: false }
    if (!(yield* check)) return yield* unavailable("Contrôle local non confirmé.")
    const turn = yield* dispatch(next)
    return { turn, fallback: (yield* outcome(server, id, turn.id)) === "proceeding" }
  })

/**
 * Automatic choice: a turn that fails before any output is renewed once with the next visible v1
 * model, which this parent then keeps. An explicit model is used alone, without fallback.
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
      const explicit = options?.coordinationModel
      const preferred = explicit ?? (yield* remembered(saved, id))
      const { model, alternatives } = yield* coordinationModels(server, original, preferred)
      if (explicit !== undefined && model !== explicit)
        return yield* unavailable(
          "Le modèle de coordination choisi n’est plus disponible. Aucune demande d’agent envoyée.",
        )
      if (!(yield* verify(parent))) return yield* unavailable("Contrôle local non confirmé.")
      const dispatch: Dispatch = (selected) =>
        send(
          id,
          AGENT_PROVISION_PROMPT,
          { model: selected },
          {
            ...dispatchInput,
            approvalPolicy: "never",
            sandboxPolicy: { type: "readOnly", networkAccess: false },
            ...coordinationMode(selected, parent.reasoningEffort ?? null),
          },
        ).pipe(Effect.onExit(() => restoreModel(server, read, id, selected, original)))
      const first = yield* dispatch(model)
      const next = explicit === undefined ? alternatives.find((m) => m !== model) : undefined
      const check = Effect.flatMap(read(id), verify)
      const { turn, fallback } = yield* renew(server, id, check, dispatch, first, next)
      const used = turn === first ? model : (next ?? model)
      if (fallback) yield* (yield* RememberCoordination)(parent, used)
      if (used !== original) {
        const save = yield* SaveDispatch
        yield* save(parent, { turnId: turn.id, workModel: original, coordinationModel: used })
      }
      return turn
    })
