import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { STORAGE_QUOTA_BYTES, StorageReply } from "@chatgpt-mod/protocol"
import {
  defineStore,
  openAgentEvidence,
  openStorage,
  PluginContext,
  Sessions,
  type SessionTurn,
  Storage,
} from "@chatgpt-mod/sdk"
import { makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect, Schema } from "effect"

import { publishStorageFile } from "../../src/main/persistence/storage-files.ts"
import { makeStorageHandler } from "../../src/main/persistence/storage.ts"

const profile = async () => {
  const root = await mkdtemp(join(tmpdir(), "chatgpt-mod-storage-"))
  const config = join(root, "profile.json")
  const dir = `${config}.storage`
  await mkdir(dir)
  const handle = makeStorageHandler(config)
  return {
    dir,
    config,
    file: join(dir, "plugin-notes.json"),
    send: async (request: unknown) => {
      const result = await Effect.runPromise(handle(request))
      expect(Schema.is(StorageReply)(result)).toBe(true)
      return result
    },
    async [Symbol.asyncDispose]() {
      await Promise.all((await readdir(dir)).map((name) => unlink(join(dir, name))))
      await rmdir(dir)
      await rm(config, { force: true })
      await rmdir(root)
    },
  }
}

const scope = { projectId: "test/project", chatId: "A" }
const target = { plugin: "notes", ...scope, key: "history" }
const read = { ...target, _tag: "Read" }
const usage = { ...scope, plugin: "notes", _tag: "Usage" }
const write = { ...target, _tag: "CompareAndSet", version: 1, expectedRevision: 0, json: '"draft"' }

const connect = (file: string) => {
  const handle = makeStorageHandler(file)
  return Effect.runSync(
    openStorage(scope).pipe(
      Effect.provideService(Storage, Storage.fromHost(handle)),
      Effect.provideService(PluginContext, {
        id: "notes",
        name: "Notes",
        publish: () => Effect.void,
      }),
    ),
  )
}

test("two windows race for a single revision, then a fresh host resumes the complete document", async () => {
  await using p = await profile()
  await rmdir(p.dir)
  const doc = defineStore(
    "history",
    1,
    Schema.Struct({ state: Schema.String, journal: Schema.Array(Schema.String) }),
  )
  const attempt = (state: string) =>
    Effect.runPromise(
      connect(p.config)
        .compareAndSet(doc, 0, { state, journal: [state] })
        .pipe(Effect.match({ onSuccess: () => state, onFailure: (error) => error.code })),
    )
  const results = await Promise.all([attempt("queued"), attempt("running")])
  expect(results.filter((result) => result === "Conflict")).toHaveLength(1)
  const winner = results[0] === "Conflict" ? results[1] : results[0]
  expect(["queued", "running"]).toContain(winner)
  expect(await readdir(p.dir)).toEqual(["plugin-notes.json"])
  await writeFile(`${p.file}.crash.partial`, "{")
  const fresh = connect(p.config)
  expect(await Effect.runPromise(fresh.read(doc))).toEqual({
    revision: 1,
    value: { state: winner, journal: [winner] },
  })
  expect(
    await Effect.runPromise(
      fresh.transaction(doc, (old) => ({
        state: "paused",
        journal: [...(old?.journal ?? []), "paused"],
      })),
    ),
  ).toBe(2)
  expect((await Effect.runPromise(connect(p.config).read(doc))).value?.journal).toEqual([
    winner,
    "paused",
  ])
})

test("cancelling an in-flight write does not release the CAS lock before publication", async () => {
  await using p = await profile()
  await p.send(write)
  const controller = new AbortController()
  const first = Effect.runPromiseExit(
    makeStorageHandler(p.config)({ ...write, expectedRevision: 1, json: '"first"' }),
    { signal: controller.signal },
  )
  controller.abort()
  const second = p.send({ ...write, expectedRevision: 1, json: '"second"' })
  expect((await first)._tag).toBe("Failure")
  expect(await second).toEqual({ _tag: "Error", code: "Conflict" })
  const doc = defineStore("history", 1, Schema.String)
  expect(await Effect.runPromise(connect(p.config).read(doc))).toEqual({
    revision: 2,
    value: "first",
  })
  expect(await readdir(p.dir)).toEqual(["plugin-notes.json"])
})

test("a full conversation keeps legacy and newly retired proofs after quota failure and restart", async () => {
  await using p = await profile()
  const plugin = "test-storage"
  const file = join(p.dir, `plugin-${plugin}.json`)
  const projectId = "project"
  const parentId = "parent"
  const job = (n: number) => ({
    id: "run/step/" + n,
    parentId,
    agentId: "child",
    turnId: "turn-" + n,
    status: "completed" as const,
  })
  const items: SessionTurn["items"] = [
    {
      kind: "command",
      id: "execution",
      command: "run checks",
      status: "completed",
      exitCode: 0,
      output: null,
    },
    { kind: "agent-message", id: "answer", text: "x".repeat(16_384) },
  ]
  const legacy = Array.from({ length: 61 }, (_, index) => {
    const { id, agentId, turnId } = job(index + 1)
    return { projectId, parentId, jobId: id, agentId, turnId, items, retired: true }
  })
  const entry = {
    projectId,
    chatId: parentId,
    key: "agent-evidence",
    version: 1,
    revision: 122,
    json: JSON.stringify(legacy),
  }
  await writeFile(file, JSON.stringify({ format: 1, plugin, entries: [entry] }))
  const open = () =>
    openAgentEvidence({ projectId, chatId: parentId }).pipe(
      Effect.provideService(Storage, Storage.fromHost(makeStorageHandler(p.config))),
      Effect.provideService(Sessions, makeTestSessions().service),
      Effect.provideService(PluginContext, {
        id: plugin,
        name: "Test plugin",
        publish: () => Effect.void,
      }),
    )
  const turn = (n: number): SessionTurn => ({
    id: job(n).turnId,
    rootTurnId: null,
    status: "completed",
    itemsView: "full",
    items,
    startedAt: null,
    completedAt: null,
    durationMs: null,
    error: null,
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* open()
        yield* evidence.result(job(62), turn(62))
        yield* evidence.retire(job(62))
      }),
    ),
  )
  expect((await readFile(file)).byteLength).toBe(1_037_021)
  const padding = { ...write, plugin, json: JSON.stringify("x".repeat(3 * 1_048_576)) }
  expect(await p.send(padding)).toEqual({ _tag: "Written", revision: 1 })
  const before = await readFile(file)
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* open()
        expect(yield* Effect.flip(evidence.result(job(63), turn(63)))).toMatchObject({
          code: "QuotaExceeded",
        })
      }),
    ),
  )
  expect(await readFile(file)).toEqual(before)
  await writeFile(file + ".crash.partial", '{"format":1')
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* open()
        expect(yield* evidence.result(job(1))).toEqual(turn(1))
        expect(yield* evidence.result(job(62))).toEqual(turn(62))
        expect(yield* Effect.flip(evidence.retire(job(63)))).toMatchObject({
          reason: "Unconfirmed",
        })
      }),
    ),
  )
})

test("plugin, profile, project, conversation and project-wide data never mix on read or list", async () => {
  await using p = await profile()
  await using other = await profile()
  const config = '{"plugins":{"notes":{"settings":{"history":"setting"}}}}'
  await writeFile(p.config, config)
  const list = { _tag: "List", ...scope, plugin: "notes", after: null, limit: 1 }
  const writes = [write, { ...write, key: "a" }, { ...write, key: "z" }]
  const replies = await Promise.all(writes.map(p.send))
  expect(replies.every((reply) => reply._tag === "Written")).toBe(true)
  expect(await p.send(list)).toEqual({ _tag: "Page", keys: ["a"], nextCursor: "a" })
  expect(await p.send({ ...list, after: "a", limit: 5 })).toEqual({
    _tag: "Page",
    keys: ["history", "z"],
    nextCursor: null,
  })
  const others = [{ plugin: "other" }, { projectId: "other" }, { chatId: "B" }, { chatId: null }]
  await Promise.all(
    others.map(async (patch) => {
      expect(await p.send({ ...read, ...patch })).toEqual({ _tag: "Read", entry: null })
      expect(await p.send({ ...list, ...patch })).toEqual({
        _tag: "Page",
        keys: [],
        nextCursor: null,
      })
    }),
  )
  expect(await other.send(read)).toEqual({ _tag: "Read", entry: null })
  expect(await readFile(p.config, "utf8")).toBe(config)
})

test("a stale migration, disabled owner or invalid request cannot replace existing data", async () => {
  await using p = await profile()
  expect(await p.send(write)).toEqual({ _tag: "Written", revision: 1 })
  const before = await readFile(p.file, "utf8")
  const migrate = { ...write, version: 2, fromVersion: 1, expectedRevision: 1, json: '"published"' }
  const patches = [{ plugin: "../x" }, { json: "{" }, { key: "" }, { secret: true }]
  await Promise.all(
    patches.map(async (patch) => {
      expect(await p.send({ ...migrate, ...patch })).toEqual({
        _tag: "Error",
        code: "InvalidRequest",
      })
    }),
  )
  expect(await p.send({ ...migrate, fromVersion: 2 })).toEqual({
    _tag: "Error",
    code: "VersionMismatch",
  })
  expect(await p.send({ ...migrate, expectedRevision: 0 })).toEqual({
    _tag: "Error",
    code: "Conflict",
  })
  await writeFile(p.config, '{"plugins":{"notes":{"enabled":false}}}')
  const denied = { _tag: "Error", code: "PermissionDenied" } as const
  expect(await p.send(read)).toEqual(denied)
  expect(await p.send(usage)).toEqual(denied)
  expect(await p.send(migrate)).toEqual(denied)
  await writeFile(p.config, "{")
  expect(await p.send(migrate)).toEqual({ _tag: "Error", code: "Unavailable" })
  expect(await readFile(p.file, "utf8")).toBe(before)
  await writeFile(p.config, "{}")
  expect(await p.send(migrate)).toEqual({ _tag: "Written", revision: 2 })
  expect(await p.send({ ...write, expectedRevision: 2 })).toEqual({
    _tag: "Error",
    code: "VersionMismatch",
  })
})

test("malformed UTF-8 cannot turn a disabled plugin into an enabled one", async () => {
  await using p = await profile()
  await p.send(write)
  const before = await readFile(p.file)
  const config = '{"plugins":{"notes":{"enabled":false}}}'
  const bytes = new TextEncoder().encode(config)
  bytes[config.indexOf("notes")] = 0xff
  await writeFile(p.config, bytes)
  expect(await p.send(read)).toEqual({ _tag: "Error", code: "Unavailable" })
  expect(await p.send({ ...write, expectedRevision: 1 })).toEqual({
    _tag: "Error",
    code: "Unavailable",
  })
  expect(await readFile(p.file)).toEqual(before)
})

test("quota counts encoded bytes across scopes, with an independent budget for another plugin", async () => {
  expect(Storage.quotaBytes).toBe(STORAGE_QUOTA_BYTES)
  await using p = await profile()
  const json = JSON.stringify("é".repeat(STORAGE_QUOTA_BYTES / 3))
  expect(await p.send({ ...write, json })).toEqual({ _tag: "Written", revision: 1 })
  const before = await readFile(p.file, "utf8")
  expect(await p.send({ ...write, chatId: "B", json })).toEqual({
    _tag: "Error",
    code: "QuotaExceeded",
  })
  expect(await readFile(p.file, "utf8")).toBe(before)
  expect(await p.send({ ...write, plugin: "other", json })).toEqual({
    _tag: "Written",
    revision: 1,
  })
})

test("one byte over a full snapshot leaves the last revision readable after restart", async () => {
  await using p = await profile()
  const db = connect(p.config)
  const doc = defineStore("history", 1, Schema.String)
  await Effect.runPromise(db.compareAndSet(doc, 0, ""))
  const overhead = (await readFile(p.file)).byteLength
  const full = "x".repeat(STORAGE_QUOTA_BYTES - overhead)
  expect(await Effect.runPromise(db.compareAndSet(doc, 1, full))).toBe(2)
  expect((await readFile(p.file)).byteLength).toBe(STORAGE_QUOTA_BYTES)
  const limit = { usedBytes: STORAGE_QUOTA_BYTES, quotaBytes: STORAGE_QUOTA_BYTES }
  expect(await Effect.runPromise(db.usage)).toEqual(limit)
  const error = await Effect.runPromise(Effect.flip(db.compareAndSet(doc, 2, full + "x")))
  expect(error.code).toBe("QuotaExceeded")
  expect(await Effect.runPromise(connect(p.config).usage)).toEqual(limit)
  expect(await Effect.runPromise(connect(p.config).read(doc))).toEqual({ revision: 2, value: full })
})

test("the publisher never replaces a readable file with bytes the next read would reject by size", async () => {
  await using p = await profile()
  await p.send(write)
  const before = await readFile(p.file)
  const oversized = new Uint8Array(STORAGE_QUOTA_BYTES + 1)
  expect(await Effect.runPromise(Effect.isFailure(publishStorageFile(p.file, oversized)))).toBe(
    true,
  )
  expect(await readFile(p.file)).toEqual(before)
  expect(await readdir(p.dir)).toEqual(["plugin-notes.json"])
})

test("a failed rename cleans its temporary file and an unreadable target is never replaced", async () => {
  await using p = await profile()
  await mkdir(p.file)
  try {
    const bytes = new TextEncoder().encode("private")
    const result = await Effect.runPromise(Effect.flip(publishStorageFile(p.file, bytes)))
    expect(result).toBe("Unavailable")
    expect(await readdir(p.dir)).toEqual(["plugin-notes.json"])
    expect(await p.send(write)).toEqual({ _tag: "Error", code: "Unavailable" })
  } finally {
    await rmdir(p.file)
  }
})

test("migration validates a copy before publication and preserves the exact original on failure", async () => {
  await using p = await profile()
  const old = defineStore("history", 1, Schema.String)
  const next = defineStore("history", 2, Schema.Int)
  const db = connect(p.config)
  await Effect.runPromise(db.compareAndSet(old, 0, "4"))
  const original = await readFile(p.file, "utf8")
  const error = await Effect.runPromise(Effect.flip(db.migrate(old, next, () => 1.5)))
  expect(error.code).toBe("InvalidData")
  expect(await readFile(p.file, "utf8")).toBe(original)
  expect(await Effect.runPromise(db.migrate(old, next, Number))).toBe(2)
  expect(await Effect.runPromise(connect(p.config).read(next))).toEqual({ revision: 2, value: 4 })
})

const entry = { ...scope, key: "history", version: 1, revision: 1, json: '"sensitive"' }
const saved = { format: 1, plugin: "notes", entries: [entry] }
test("usage counts the original UTF-8 bytes across scopes without rewriting a v1 snapshot", async () => {
  await using p = await profile()
  const db = connect(p.config)
  const empty = { usedBytes: 0, quotaBytes: 4_194_304 }
  expect(await Effect.runPromise(db.usage)).toEqual(empty)
  expect(await readdir(p.dir)).toEqual([])
  const other = { ...entry, projectId: "other", chatId: null, json: JSON.stringify('é"💡') }
  const raw = "\uFEFF" + JSON.stringify({ ...saved, entries: [entry, other] }, null, 2) + "\n"
  await writeFile(p.file, raw)
  await writeFile(p.file + ".partial", "ignored")
  const bytes = await readFile(p.file)
  expect(await Effect.runPromise(db.usage)).toEqual({ ...empty, usedBytes: bytes.byteLength })
  expect(await p.send({ ...usage, plugin: "other" })).toEqual({ ...empty, _tag: "Usage" })
  expect(await readFile(p.file)).toEqual(bytes)
})

test.each([
  "{sensitive",
  JSON.stringify({ ...saved, plugin: "other" }),
  JSON.stringify({ ...saved, format: 2 }),
  JSON.stringify({ ...saved, entries: [entry, entry] }),
  JSON.stringify({ ...saved, entries: [{ ...entry, json: "invalid" }] }),
])("corruption #%# is never treated as an empty store or leaked", async (bad) => {
  await using p = await profile()
  await writeFile(p.file, bad)
  expect(await p.send(read)).toEqual({ _tag: "Error", code: "Corrupt" })
  expect(await p.send(usage)).toEqual({ _tag: "Error", code: "Corrupt" })
  expect(await p.send(write)).toEqual({ _tag: "Error", code: "Corrupt" })
  expect(await readFile(p.file, "utf8")).toBe(bad)
})
