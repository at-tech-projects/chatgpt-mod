import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect, Schema } from "effect"
import { useMemo } from "react"

import { useService } from "../react/react-services.tsx"

const Id = Schema.String.check(Schema.isBetweenLength(1, 512), Schema.isTrimmed())
const Positive = Schema.Int.check(Schema.isGreaterThan(0))
const Target = Schema.Struct({
  plugin: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u), Schema.isMaxLength(120)),
  projectId: Id,
  chatId: Schema.NullOr(Id),
})

/** Pass null explicitly for project-wide data. Never inferred from the visible chat. */
export interface StorageScope {
  readonly projectId: string
  readonly chatId: string | null
}

export interface Store<A> {
  readonly key: string
  readonly version: number
  readonly schema: Schema.ConstraintCodec<A, unknown>
}

export const defineStore = <A>(
  key: string,
  version: number,
  schema: Schema.ConstraintCodec<A, unknown>,
): Store<A> => ({ key, version, schema })

export interface StorageSnapshot<A> {
  /** Zero only for a document that has never been written. */
  readonly revision: number
  readonly value: A | undefined
}

const Code = Schema.Literals([
  "Unsupported",
  "PermissionDenied",
  "InvalidRequest",
  "InvalidData",
  "VersionMismatch",
  "Conflict",
  "QuotaExceeded",
  "Corrupt",
  "Unavailable",
])

export class StorageError extends Schema.TaggedError<
  StorageError,
  { readonly brand: unique symbol }
>()("StorageError", { code: Code }) {}

const failure = (code: typeof Code.Type) => new StorageError({ code })
const invalid = () => failure("InvalidData")
const unavailable = () => failure("Unavailable")

type Command =
  | { readonly _tag: "Usage" }
  | { readonly _tag: "Read"; readonly key: string }
  | {
      readonly _tag: "CompareAndSet"
      readonly key: string
      readonly version: number
      readonly expectedRevision: number
      readonly fromVersion?: number
      readonly json: string
    }
  | { readonly _tag: "List"; readonly after: string | null; readonly limit: number }

type Request = Command & typeof Target.Type
type Host = (request: Request) => Effect.Effect<unknown, StorageError>
const send = Symbol("storage")

/** Inject Storage and use openStorage or useStorage. Only the host implements the transport. */
export class Storage extends Context.Service<Storage, { readonly [send]: Host }>()(
  "@chatgpt-mod/sdk/Storage",
) {
  /** Shared by all scopes of one plugin, including the on-disk envelope. */
  static readonly quotaBytes = 4_194_304

  static fromHost(host: Host): Storage["Service"] {
    return { [send]: host }
  }
}

// The envelope stores this JSON as a string. Only the host knows the other entries.
const fitsQuota = (json: string) =>
  json.length <= Storage.quotaBytes &&
  new TextEncoder().encode(JSON.stringify(json)).byteLength <= Storage.quotaBytes

const Read = Schema.TaggedStruct("Read", {
  entry: Schema.NullOr(
    Schema.Struct({
      version: Positive,
      revision: Positive,
      json: Schema.String.check(Schema.makeFilter(fitsQuota)),
    }),
  ),
})
const Written = Schema.TaggedStruct("Written", { revision: Positive })
const Usage = Schema.TaggedStruct("Usage", {
  usedBytes: Schema.Natural,
  quotaBytes: Positive,
}).check(Schema.makeFilter(({ usedBytes, quotaBytes }) => usedBytes <= quotaBytes))
const Page = Schema.TaggedStruct("Page", {
  keys: Schema.Array(Id).check(Schema.isMaxLength(100)),
  nextCursor: Schema.NullOr(Id),
})
const Failed = Schema.TaggedStruct("Error", { code: Code })
const strict = { onExcessProperty: "error" } as const

const validPage = (page: typeof Page.Type, after: string | null, limit: number) => {
  let previous = after
  for (const key of page.keys) {
    if (previous !== null && key <= previous) return false
    previous = key
  }
  return (
    page.keys.length <= limit &&
    (page.nextCursor === null || (page.keys.length === limit && page.nextCursor === previous))
  )
}

const transport =
  (service: Storage["Service"], target: typeof Target.Type) =>
  <A>(command: Command, reply: Schema.ConstraintDecoder<A>) =>
    Effect.gen(function* () {
      if (!Schema.is(Target)(target)) return yield* failure("InvalidRequest")
      return yield* service[send]({ ...command, ...target }).pipe(
        Effect.flatMap((result) =>
          Schema.is(Failed)(result)
            ? Effect.fail(failure(result.code))
            : Schema.decodeUnknownEffect(reply, strict)(result).pipe(Effect.mapError(unavailable)),
        ),
        // Older loaders reject the new command after local scope validation.
        Effect.mapError((error) =>
          command._tag === "Usage" && error.code === "InvalidRequest"
            ? failure("Unsupported")
            : error,
        ),
      )
    })

const valid = (store: Store<unknown>) =>
  Schema.is(Id)(store.key) && Schema.is(Positive)(store.version)

const decode = <A>(store: Store<A>, json: string) =>
  Schema.decodeEffect(
    Schema.fromJsonString(store.schema),
    strict,
  )(json).pipe(
    Effect.mapError(invalid),
    Effect.filterOrFail((value) => value !== undefined, invalid),
    Effect.catchDefect(() => Effect.fail(invalid())),
  )

/** Verify the exact JSON the next reader will get before committing even a migration. */
const encode = <A>(store: Store<A>, value: A) =>
  Schema.encodeEffect(
    store.schema,
    strict,
  )(value).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Json)),
    Effect.flatMap((data) => Effect.try(() => JSON.stringify(data))),
    Effect.mapError(invalid),
    Effect.filterOrFail(fitsQuota, () => failure("QuotaExceeded")),
    Effect.tap((json) => decode(store, json)),
    Effect.catchDefect(() => Effect.fail(invalid())),
  )

const documents = (request: ReturnType<typeof transport>) => {
  const read = <A>(store: Store<A>): Effect.Effect<StorageSnapshot<A>, StorageError> =>
    Effect.gen(function* () {
      if (!valid(store)) return yield* failure("InvalidRequest")
      const { entry } = yield* request({ _tag: "Read", key: store.key }, Read)
      if (entry === null) return { revision: 0, value: undefined }
      if (entry.version !== store.version) return yield* failure("VersionMismatch")
      return { revision: entry.revision, value: yield* decode(store, entry.json) }
    })

  const write = <A>(store: Store<A>, expectedRevision: number, value: A, fromVersion?: number) =>
    Effect.gen(function* () {
      if (!valid(store) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        return yield* failure("InvalidRequest")
      }
      const json = yield* encode(store, value)
      const result = yield* request(
        {
          _tag: "CompareAndSet",
          key: store.key,
          version: store.version,
          expectedRevision,
          json,
          ...(fromVersion === undefined ? {} : { fromVersion }),
        },
        Written,
      )
      if (result.revision !== expectedRevision + 1) return yield* unavailable()
      return result.revision
    })
  return { read, write }
}

const bind = (service: Storage["Service"], plugin: string, { projectId, chatId }: StorageScope) => {
  const request = transport(service, { projectId, chatId, plugin })
  const { read, write } = documents(request)
  return {
    plugin,
    usage: request({ _tag: "Usage" }, Usage).pipe(
      Effect.map(({ usedBytes, quotaBytes }) => ({ usedBytes, quotaBytes }) as const),
    ),
    read,
    compareAndSet: <A>(store: Store<A>, revision: number, value: NoInfer<A>) =>
      write(store, revision, value),
    /** One read, one pure transformation, one CAS. No replay on conflict or lost reply. */
    transaction: <A>(store: Store<A>, update: (value: A | undefined) => NoInfer<A>) =>
      Effect.gen(function* () {
        const { revision, value } = yield* read(store)
        const next = yield* Effect.try({ try: () => update(value), catch: invalid })
        return yield* write(store, revision, next)
      }),
    migrate: <A, B>(previous: Store<A>, next: Store<B>, upgrade: (value: A) => NoInfer<B>) =>
      Effect.gen(function* () {
        if (previous.key !== next.key || previous.version >= next.version) {
          return yield* failure("InvalidRequest")
        }
        const { revision, value } = yield* read(previous)
        if (value === undefined) return yield* failure("VersionMismatch")
        const upgraded = yield* Effect.try({ try: () => upgrade(value), catch: invalid })
        return yield* write(next, revision, upgraded, previous.version)
      }),
    list: ({ after = null, limit = 50 }: { after?: string | null; limit?: number } = {}) =>
      Effect.gen(function* () {
        if (
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > 100 ||
          (after !== null && !Schema.is(Id)(after))
        ) {
          return yield* failure("InvalidRequest")
        }
        const page = yield* request({ _tag: "List", after, limit }, Page)
        if (!validPage(page, after, limit)) return yield* unavailable()
        return { keys: page.keys, nextCursor: page.nextCursor }
      }),
  }
}

export type StorageClient = Omit<ReturnType<typeof bind>, "usage"> & {
  /** Fresh snapshot size across all scopes. Does not reserve space. */
  readonly usage?: ReturnType<typeof bind>["usage"]
}

/** Captures the owner at setup so event handlers need no ambient plugin context. */
export const openStorage = (scope: StorageScope) =>
  Effect.gen(function* () {
    const service = yield* Storage
    const owner = yield* PluginContext
    return bind(service, owner.id, scope)
  })

export const useStorage = ({ projectId, chatId }: StorageScope) => {
  const service = useService(Storage)
  const owner = useService(PluginContext)
  return useMemo(
    () => bind(service, owner.id, { projectId, chatId }),
    [service, owner.id, projectId, chatId],
  )
}
