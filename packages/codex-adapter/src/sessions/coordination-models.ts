import { type AppServer, SessionError, type Sessions, type SessionThread } from "@chatgpt-mod/sdk"
import { Context, Effect, Schema } from "effect"

import { Empty, Id, type ModelsQuery } from "./protocol.ts"

type Server = AppServer["Service"]
type Service = Sessions["Service"]
export type Send = (
  id: string,
  text: string,
  options: Parameters<Service["startTurn"]>[2],
  policy: object,
) => ReturnType<Service["startTurn"]>

export const name = Id.check(Schema.isTrimmed(), Schema.isPattern(/^[^\p{Cc}]+$/u))
export const DispatchReceipt = Schema.Struct({
  turnId: Id,
  workModel: name,
  coordinationModel: name,
})
export const SaveDispatch = Context.Reference<
  (parent: SessionThread, dispatch: typeof DispatchReceipt.Type) => Effect.Effect<void>
>("codex-adapter/SaveDispatch", { defaultValue: () => () => Effect.void })
/** What worked for this parent after a renewal: the channel without tool output, a model or both. */
export interface Memory {
  readonly model?: string
  readonly channel?: "instructions"
}
/** Keep for this parent what worked after a renewal. */
export const RememberCoordination = Context.Reference<
  (parent: SessionThread, memory: Memory) => Effect.Effect<void>
>("codex-adapter/RememberCoordination", { defaultValue: () => () => Effect.void })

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
export const unavailable = (message: string) => new SessionError({ reason: "unavailable", message })
const invalidCatalog = () =>
  unavailable("Catalogue des modèles indisponible ou invalide. Aucune demande d’agent envoyée.")

// The public SDK projects model/list without multiAgentVersion.
const coordinationCatalog = (server: Server) =>
  Effect.gen(function* () {
    let cursor: string | null = null
    const seen = new Set<string>()
    const v1: string[] = []
    const visible = new Set<string>()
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
        visible.add(entry.model)
        if (entry.multiAgentVersion === "v1" && !v1.includes(entry.model)) v1.push(entry.model)
      }
      cursor = result.nextCursor
      if (cursor !== null) {
        if (seen.has(cursor)) return yield* invalidCatalog()
        seen.add(cursor)
      }
    } while (cursor !== null)
    return { v1, visible }
  })

/** Visible v1 models in catalog order, for an explicit choice. */
export const listCoordinationModels = (server: Server) =>
  coordinationCatalog(server).pipe(Effect.map(({ v1 }) => v1))

// A preferred model (explicit or remembered) wins while it stays visible and v1. Then the current
// model if it is v1, then the first v1 of the catalog. The others remain for a single fallback.
export const coordinationModels = (
  server: Server,
  current: string | null,
  preferred?: string | null,
) =>
  Effect.gen(function* () {
    const { v1, visible } = yield* coordinationCatalog(server)
    const [first] = v1
    if (first === undefined)
      return yield* unavailable(
        "Aucun modèle visible ne déclare le mode multi-agent v1. Aucune demande d’agent envoyée.",
      )
    const pick = [preferred, current].find((m) => m !== undefined && m !== null && v1.includes(m))
    const model = pick ?? first
    const child =
      current !== null && visible.has(current) && current !== model ? current : undefined
    return { model, child, alternatives: v1 }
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
