import {
  AGENT_PROVISION_PROMPT,
  type AppServer,
  SessionError,
  type Sessions,
  type SessionThread,
} from "@chatgpt-mod/sdk"
import { Context, Effect, Schema } from "effect"

import { dispatchInput } from "./dispatch.ts"
import { rootTurnInstructions } from "./guard-config.ts"
import { Empty, Id, type ModelsQuery } from "./protocol.ts"

type Server = AppServer["Service"]
type Service = Sessions["Service"]
export type Send = (
  id: string,
  text: string,
  options: Parameters<Service["startTurn"]>[2],
  policy: object,
) => ReturnType<Service["startTurn"]>

const name = Id.check(Schema.isTrimmed(), Schema.isPattern(/^[^\p{Cc}]+$/u))
export const DispatchReceipt = Schema.Struct({
  turnId: Id,
  workModel: name,
  coordinationModel: name,
})
export const SaveDispatch = Context.Reference<
  (parent: SessionThread, dispatch: typeof DispatchReceipt.Type) => Effect.Effect<void>
>("codex-adapter/SaveDispatch", { defaultValue: () => () => Effect.void })

const page = Schema.decodeUnknownEffect(
  Schema.Struct({
    data: Schema.Array(
      Schema.Struct({
        model: name,
        hidden: Schema.Boolean,
        multiAgentVersion: Schema.optionalKey(Schema.NullOr(Schema.String)),
      }),
    ),
    nextCursor: Schema.NullOr(Id),
  }),
)
const unavailable = (message: string) => new SessionError({ reason: "unavailable", message })
const invalidCatalog = () =>
  unavailable("Catalogue des modèles indisponible ou invalide. Aucune demande d’agent envoyée.")

// The public SDK projects model/list without multiAgentVersion.
export const coordinationModels = (server: Server, current: string | null) =>
  Effect.gen(function* () {
    let cursor: string | null = null
    const seen = new Set<string>()
    let first: string | undefined
    let child: string | undefined
    do {
      const params: typeof ModelsQuery.Type = {
        includeHidden: false,
        ...(cursor === null ? {} : { cursor }),
      }
      const result = yield* server
        .request("model/list", params)
        .pipe(Effect.flatMap(page), Effect.mapError(invalidCatalog))
      for (const entry of result.data) {
        if (entry.hidden) continue
        if (entry.model === current) child = entry.model
        if (entry.multiAgentVersion !== "v1") continue
        if (entry.model === current) return { model: entry.model, child: undefined }
        first ??= entry.model
      }
      cursor = result.nextCursor
      if (cursor !== null) {
        if (seen.has(cursor)) return yield* invalidCatalog()
        seen.add(cursor)
      }
    } while (cursor !== null)
    if (first === undefined)
      return yield* unavailable(
        "Aucun modèle visible ne déclare le mode multi-agent v1. Aucune demande d’agent envoyée.",
      )
    return { model: first, child }
  })

// turn/start persists model. thread/settings/update only changes subsequent turns.
const restoreModel = (
  server: Server,
  read: Service["read"],
  threadId: string,
  selected: string,
  original: string,
) =>
  Effect.gen(function* () {
    if (selected === original || (yield* read(threadId)).model !== selected) return
    const result = yield* server.request("thread/settings/update", { threadId, model: original })
    yield* Schema.decodeUnknownEffect(Empty)(result)
  }).pipe(
    Effect.mapError(() =>
      unavailable(
        "Rétablissement du modèle non confirmé. Vérifiez le parent avant tout nouvel envoi.",
      ),
    ),
  )

// The server fixes the agent protocol on the first turn, even when it is only a question.
// Keep ordinary user input and the host's reservation policy, never a dispatch tool output.
export const guardedDiscussion =
  (
    server: Server,
    read: Service["read"],
    verify: (parent: SessionThread) => Effect.Effect<boolean>,
  ) =>
  (start: Service["startTurn"]): NonNullable<Service["startGuardedDiscussion"]> =>
  (id, text) =>
    Effect.gen(function* () {
      const parent = yield* read(id)
      const original = parent.model
      if (!Schema.is(name)(original) || !text.trim())
        return yield* unavailable("Discussion indisponible.")
      const { model } = yield* coordinationModels(server, original)
      if (!(yield* verify(parent))) return yield* unavailable("Contrôle local non confirmé.")
      return yield* start(id, text, { model }).pipe(
        Effect.onExit(() => restoreModel(server, read, id, model, original)),
      )
    })

// Pending subagent notifications reach the model in this turn. Per-turn instructions also update
// roots created before the current rules, and Codex keeps them for the following turns.
// The effort stays the parent's own. restoreModel then covers the persisted model.
const coordinationMode = (model: string, effort: string | null) => ({
  collaborationMode: {
    mode: "default",
    settings: { model, reasoning_effort: effort, developer_instructions: rootTurnInstructions },
  },
})

export const provisionAgent =
  (
    server: Server,
    read: Service["read"],
    send: Send,
    verify: (parent: SessionThread) => Effect.Effect<boolean>,
  ): Service["requestAgent"] =>
  (id) =>
    Effect.gen(function* () {
      const parent = yield* read(id)
      const original = parent.model
      if (!Schema.is(name)(original)) return yield* unavailable("Modèle du parent non confirmé.")
      const { model } = yield* coordinationModels(server, original)
      if (!(yield* verify(parent))) return yield* unavailable("Contrôle local non confirmé.")
      const turn = yield* send(
        id,
        AGENT_PROVISION_PROMPT,
        { model },
        {
          ...dispatchInput,
          approvalPolicy: "never",
          sandboxPolicy: { type: "readOnly", networkAccess: false },
          ...coordinationMode(model, parent.reasoningEffort ?? null),
        },
      ).pipe(Effect.onExit(() => restoreModel(server, read, id, model, original)))
      if (model !== original) {
        const save = yield* SaveDispatch
        yield* save(parent, { turnId: turn.id, workModel: original, coordinationModel: model })
      }
      return turn
    })
