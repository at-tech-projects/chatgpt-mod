import {
  defineStore,
  type Sessions,
  type SessionThread,
  type StorageClient,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

// Finished agents still count toward the engine limit until the session is reloaded.
// A ticket uses about four agents, so the engine default blocks the second ticket.
export const sessionCapacity = 48

// Codex counts every agent created since it loaded the root, finished and archived ones too.
const Places = Schema.Struct({
  /** Agents created by the scheduler since the last reload of the root. */
  created: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  /** Places of the session, chosen at creation or observed at a refusal. */
  limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
})
type Places = typeof Places.Type
const store = defineStore("agent-places", 1, Places)

export const notReloaded =
  "Codex a refusé la création de l’agent et la session n’a pas pu être rechargée pour libérer des places. Laissez finir les missions en cours, puis choisissez Reprendre. Si le refus persiste, redémarrez Codex et reprenez la dernière session."

/** Remember the capacity requested for a new guarded session, before any agent exists. */
export const rememberCapacity = (storage: StorageClient, limit: number) =>
  storage.read(store).pipe(
    Effect.flatMap(({ revision }) => storage.compareAndSet(store, revision, { created: 0, limit })),
    Effect.asVoid,
    Effect.catch(() => Effect.logWarning("Agent places unavailable.")),
  )

type Spawn<E> = (
  requestId: string,
  options: { readonly retryRefused: boolean; readonly coordinationModel?: string },
) => Effect.Effect<SessionThread, E>

interface Placement {
  readonly sessions: Sessions["Service"]
  readonly chatId: string
  readonly retryRefused: boolean
  /** Explicit coordination model of the project. Absent for the host's automatic choice. */
  readonly coordinationModel?: string
  /** Tasks the project may run at once. They need places while the root is reloaded. */
  readonly concurrency: number
}

const refusal = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "_tag" in error &&
  error._tag === "AgentJobError" &&
  "reason" in error &&
  error.reason === "SpawnRefused"

const counter = (storage: StorageClient) => {
  const read = storage.read(store).pipe(
    Effect.map(({ value }) => value ?? { created: 0 }),
    Effect.orElseSucceed((): Places => ({ created: 0 })),
  )
  // The count only advances or delays the next reload. A lost update never blocks work.
  const update = (change: (places: Places) => Places) =>
    storage.read(store).pipe(
      Effect.flatMap(({ value, revision }) =>
        storage.compareAndSet(store, revision, change(value ?? { created: 0 })),
      ),
      Effect.retry({ times: 2, while: (error) => error.code === "Conflict" }),
      Effect.asVoid,
      Effect.catch(() => Effect.logWarning("Agent count unavailable.")),
    )
  return { read, update }
}

/** The chat journal counts the agents created since the last reload of its guarded root. */
export const agentPlaces = (storage: StorageClient, defaultLimit = sessionCapacity) => {
  const { read, update } = counter(storage)
  const reload = ({ sessions, chatId }: Placement, places: Places) =>
    Effect.gen(function* () {
      if (!sessions.recycleGuarded) return false
      const proof = yield* sessions.recycleGuarded(chatId)
      if (proof.status !== "guarded" || proof.chatId !== chatId) return false
      yield* update(() => ({ ...places, created: 0 }))
      return true
    }).pipe(Effect.orElseSucceed(() => false))
  const counted = (agent: SessionThread) =>
    update((places) => ({ ...places, created: places.created + 1 })).pipe(Effect.as(agent))
  // A refusal reveals the actual capacity, unless the count missed some agents.
  const afterRefusal = (placement: Placement) =>
    Effect.gen(function* () {
      const { created, limit } = yield* read
      const observed = created > 0 ? Math.min(limit ?? created, created) : limit
      const places = observed === undefined ? { created } : { created, limit: observed }
      return yield* reload(placement, places)
    })
  return {
    /** Create one agent. A refusal reloads the root at rest, then renews the same request once. */
    spawn: <E>(spawnAgent: Spawn<E>, requestId: string, placement: Placement) =>
      Effect.gen(function* () {
        const before = yield* read
        const limit = before.limit ?? defaultLimit
        if (before.created > 0 && before.created >= Math.max(1, limit - placement.concurrency))
          yield* reload(placement, before)
        const { retryRefused, coordinationModel } = placement
        const model = coordinationModel === undefined ? {} : { coordinationModel }
        const first = yield* Effect.result(spawnAgent(requestId, { retryRefused, ...model }))
        if (first._tag === "Success") return yield* counted(first.success)
        if (!refusal(first.failure)) return yield* Effect.fail(first.failure)
        if (!(yield* afterRefusal(placement))) return yield* Effect.fail(notReloaded)
        return yield* counted(yield* spawnAgent(requestId, { retryRefused: true, ...model }))
      }),
  }
}
