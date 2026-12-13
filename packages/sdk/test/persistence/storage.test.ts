import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  Anchors,
  definePlugin,
  defineStore,
  mount,
  openStorage,
  PluginContext,
  Slots,
  Storage,
  type StorageClient,
  StorageError,
  type StorageScope,
  useStorage,
} from "@chatgpt-mod/sdk"
import { fakeStorage, testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const scope = { projectId: "project", chatId: "thread" }
const count = defineStore("count", 1, Schema.Int)

const connect = (service: Storage["Service"], target: StorageScope = scope) =>
  Effect.runSync(
    openStorage(target).pipe(
      Effect.provideService(Storage, service),
      Effect.provideService(PluginContext, {
        id: "demo",
        name: "Demo",
        publish: () => Effect.void,
      }),
    ),
  )

test("setup and React bind the actual owner, across two testCore windows and a restart", async () => {
  const first = testCore()
  const supplied = { ...scope, plugin: "other" }
  const clients = new Map<string, StorageClient>()
  const plugin = (id: string, windowId: string) =>
    definePlugin({
      id,
      inject: [Storage, Slots],
      config: Schema.Struct({}),
      setup: () =>
        Effect.gen(function* () {
          clients.set(windowId, yield* openStorage(supplied))
          return yield* mount(Anchors.Sidebar.ProjectsHeader, function Widget() {
            clients.set(`${windowId}-view`, useStorage(supplied))
            return null
          })
        }),
    })
  const client = (name: string) => {
    const found = clients.get(name)
    if (found === undefined) throw new Error(`Missing test client ${name}`)
    return found
  }
  const a = await first.start(plugin("demo", "a"), plugin("other", "other"))
  const b = await testCore({ storage: first.storage }).start(plugin("demo", "b"))
  try {
    expect(await Effect.runPromise(client("a-view").compareAndSet(count, 0, 5))).toBe(1)
    const usage = client("b-view").usage
    if (!usage) throw new Error("Missing React storage usage")
    expect((await Effect.runPromise(usage)).usedBytes).toBeGreaterThan(0)
    expect(await Effect.runPromise(client("a").read(count))).toEqual({ revision: 1, value: 5 })
    expect(await Effect.runPromise(client("b-view").read(count))).toEqual({ revision: 1, value: 5 })
    expect(await Effect.runPromise(client("other").read(count))).toEqual({
      revision: 0,
      value: undefined,
    })
    expect(
      (await Effect.runPromise(Effect.flip(client("b").compareAndSet(count, 0, 8)))).code,
    ).toBe("Conflict")
    expect(first.stored.size).toBe(0)
  } finally {
    await b.close()
    await a.close()
  }
  const restarted = await first.start(plugin("demo", "restarted"))
  try {
    expect(await Effect.runPromise(client("restarted").read(count))).toEqual({
      revision: 1,
      value: 5,
    })
  } finally {
    await restarted.close()
  }
})

test("usage is a fresh, plugin-wide measurement with the fake's actual quota", async () => {
  const service = fakeStorage({ quotaBytes: 500 })
  const db = connect(service)
  const other = connect(service, { projectId: "other", chatId: null })
  const doc = defineStore("text", 1, Schema.String)
  const empty = { usedBytes: 0, quotaBytes: 500 }
  expect(await Effect.runPromise(db.usage)).toEqual(empty)
  await Effect.runPromise(other.compareAndSet(doc, 0, 'é"💡'))
  const entry = {
    projectId: "other",
    chatId: null,
    key: "text",
    version: 1,
    revision: 1,
    json: JSON.stringify('é"💡'),
  }
  const usedBytes = new TextEncoder().encode(
    JSON.stringify({ format: 1, plugin: "demo", entries: [entry] }),
  ).length
  expect(await Effect.runPromise(db.usage)).toEqual({ usedBytes, quotaBytes: 500 })
  const error = await Effect.runPromise(Effect.flip(other.compareAndSet(doc, 1, "x".repeat(500))))
  expect(error.code).toBe("QuotaExceeded")
  expect(await Effect.runPromise(other.usage)).toEqual({ usedBytes, quotaBytes: 500 })
  expect(await Effect.runPromise(db.list())).toEqual({ keys: [], nextCursor: null })
  await Effect.runPromise(other.compareAndSet(doc, 1, "a"))
  expect((await Effect.runPromise(db.usage)).usedBytes).toBeLessThan(usedBytes)
})

test("only an old host's InvalidRequest on Usage means Unsupported", async () => {
  const seen: unknown[] = []
  const service = Storage.fromHost((request) => {
    seen.push(request)
    return Effect.succeed({ _tag: "Error", code: "InvalidRequest" })
  })
  const db = connect(service)
  expect((await Effect.runPromise(Effect.flip(db.usage))).code).toBe("Unsupported")
  expect(seen).toEqual([{ _tag: "Usage", plugin: "demo", ...scope }])
  expect((await Effect.runPromise(Effect.flip(db.read(count)))).code).toBe("InvalidRequest")
  const invalid = connect(service, { ...scope, projectId: "" })
  expect((await Effect.runPromise(Effect.flip(invalid.usage))).code).toBe("InvalidRequest")
  expect(seen).toHaveLength(2)
  const old = connect(
    Storage.fromHost(() => Effect.fail(new StorageError({ code: "InvalidRequest" }))),
  )
  expect((await Effect.runPromise(Effect.flip(old.usage))).code).toBe("Unsupported")
})

test.each(["PermissionDenied", "Corrupt", "Conflict", "Unavailable", "QuotaExceeded"] as const)(
  "usage propagates %s without inventing a free budget",
  async (code) => {
    const db = connect(fakeStorage({ failure: () => code }))
    expect((await Effect.runPromise(Effect.flip(db.usage))).code).toBe(code)
  },
)

test.each([
  { usedBytes: -1 },
  { usedBytes: 501 },
  { usedBytes: 0.1 },
  { quotaBytes: -1 },
  { quotaBytes: 1.2 },
  { quotaBytes: Number.MAX_SAFE_INTEGER + 1 },
  { private: "data" },
])("usage refuses malformed host counters or extra data #%#", async (patch) => {
  const db = connect(
    Storage.fromHost(() =>
      Effect.succeed({ _tag: "Usage", usedBytes: 0, quotaBytes: 500, ...patch }),
    ),
  )
  expect((await Effect.runPromise(Effect.flip(db.usage))).code).toBe("Unavailable")
})

test("a failed migration leaves the old codec readable and a successful upgrade fences old writers", () => {
  const db = connect(fakeStorage())
  const old = defineStore("data", 1, Schema.FiniteFromString)
  const next = defineStore("data", 2, Schema.Struct({ n: Schema.Int }))
  return Effect.runPromise(
    Effect.gen(function* () {
      yield* db.compareAndSet(old, 0, 3)
      expect((yield* Effect.flip(db.read(next))).code).toBe("VersionMismatch")
      expect((yield* Effect.flip(db.migrate(old, next, () => ({ n: 1.5 })))).code).toBe(
        "InvalidData",
      )
      expect(
        (yield* Effect.flip(
          db.migrate(old, next, () => {
            throw new Error("private")
          }),
        )).code,
      ).toBe("InvalidData")
      expect(yield* db.read(old)).toEqual({ revision: 1, value: 3 })
      expect(yield* db.migrate(old, next, (n) => ({ n }))).toBe(2)
      expect((yield* Effect.flip(db.compareAndSet(old, 2, 9))).code).toBe("VersionMismatch")
      expect(yield* db.read(next)).toEqual({ revision: 2, value: { n: 3 } })
    }),
  )
})

test("transaction callbacks cannot mutate the stored value, even on failure", () => {
  const db = connect(fakeStorage())
  const store = defineStore("data", 1, Schema.Struct({ n: Schema.Int }))
  return Effect.runPromise(
    Effect.gen(function* () {
      const start = { n: 1 }
      yield* db.transaction(store, () => start)
      start.n = 5
      const failed = yield* Effect.flip(
        db.transaction(store, (value) => {
          if (value !== undefined) Reflect.set(value, "n", 10)
          throw new Error("private")
        }),
      )
      expect(failed.code).toBe("InvalidData")
      expect(JSON.stringify(failed)).not.toContain("private")
      expect(yield* db.read(store)).toEqual({ revision: 1, value: { n: 1 } })
      expect((yield* Effect.flip(db.compareAndSet(store, 1, { n: Number.NaN }))).code).toBe(
        "InvalidData",
      )
      expect((yield* Effect.flip(db.read(defineStore("data", 1, Schema.String)))).code).toBe(
        "InvalidData",
      )
    }),
  )
})

test("UTF-8 and JSON escaping can exceed the quota before a document reaches the host", async () => {
  let sent = 0
  const db = connect(
    Storage.fromHost(() => {
      sent++
      return Effect.succeed({ _tag: "Written", revision: 1 })
    }),
  )
  const doc = defineStore("long", 1, Schema.String)
  const values = ["é".repeat(Storage.quotaBytes / 2), '"'.repeat(Storage.quotaBytes / 4)]
  await Promise.all(
    values.map(async (text) => {
      const error = await Effect.runPromise(Effect.flip(db.compareAndSet(doc, 0, text)))
      expect(error.code).toBe("QuotaExceeded")
    }),
  )
  expect(sent).toBe(0)
})

test("the fake paginates scoped keys, enforces quota and can revoke access between operations", () => {
  let denied = false
  const service = fakeStorage({
    quotaBytes: 500,
    failure: () => (denied ? "PermissionDenied" : undefined),
  })
  const db = connect(service)
  const project = connect(service, { ...scope, chatId: null })
  return Effect.runPromise(
    Effect.gen(function* () {
      yield* db.compareAndSet(count, 0, 1)
      yield* db.compareAndSet(defineStore("a", 1, Schema.Int), 0, 2)
      expect(yield* db.list({ limit: 1 })).toEqual({ keys: ["a"], nextCursor: "a" })
      expect(yield* db.list({ after: "a" })).toEqual({ keys: ["count"], nextCursor: null })
      expect((yield* project.list()).keys).toEqual([])
      expect(
        (yield* Effect.flip(
          project.compareAndSet(defineStore("x", 1, Schema.String), 0, "é".repeat(200)),
        )).code,
      ).toBe("QuotaExceeded")
      expect((yield* Effect.flip(db.list({ limit: 0 }))).code).toBe("InvalidRequest")
      expect(
        (yield* Effect.flip(connect(service, { ...scope, chatId: "" }).read(count))).code,
      ).toBe("InvalidRequest")
      denied = true
      expect((yield* Effect.flip(db.read(count))).code).toBe("PermissionDenied")
      denied = false
      expect((yield* db.read(count)).value).toBe(1)
    }),
  )
})
