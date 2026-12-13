import { join } from "node:path"
import type { DatabaseSync } from "node:sqlite"

import type { TrackerRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

import { corrupt, regularFile, unavailable } from "./tracker-files.ts"
import { decodeRow, page, pageSize, plan, ticket } from "./tracker-local.ts"

const create = `CREATE TABLE tickets (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('open','closed')),
  revision TEXT NOT NULL, initial TEXT NOT NULL
) STRICT`

// SQLITE_ERROR (missing schema), SQLITE_CORRUPT and SQLITE_NOTADB.
const invalidData = Schema.is(Schema.Struct({ errcode: Schema.Literals([1, 11, 26]) }))
const sql = <A>(run: () => A) =>
  Effect.try({ try: run, catch: (cause) => (invalidData(cause) ? corrupt() : unavailable()) })
const exec = (db: DatabaseSync, statement: string) =>
  sql(() => {
    db.exec(statement)
  })

// Reading TEXT through the driver can silently replace invalid UTF-8 with U+FFFD.
const select = `SELECT id, state, revision, initial, CAST(title AS BLOB) AS title,
  CAST(body AS BLOB) AS body FROM tickets`
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
const decode = (raw: Record<string, unknown>) =>
  Effect.gen(function* () {
    const { title, body } = raw
    if (!(title instanceof Uint8Array && body instanceof Uint8Array))
      return yield* Effect.fail(corrupt())
    const text = yield* Effect.try({
      try: () => ({ title: decoder.decode(title), body: decoder.decode(body) }),
      catch: corrupt,
    })
    return yield* decodeRow({ ...raw, ...text }).pipe(Effect.mapError(corrupt))
  })

const execute = (db: DatabaseSync, request: TrackerRequest, key: string) =>
  Effect.gen(function* () {
    if (request._tag === "List") {
      const rows = yield* sql(() =>
        key === ""
          ? db.prepare(select + " ORDER BY id LIMIT ?").all(pageSize + 1)
          : db.prepare(select + " WHERE id > ? ORDER BY id LIMIT ?").all(key, pageSize + 1),
      )
      return page(yield* Effect.forEach(rows.slice(0, pageSize), decode), rows.length > pageSize)
    }
    // Hold the writer lock across the version check. Closing rolls back an unfinished transaction.
    yield* exec(db, "BEGIN IMMEDIATE")
    const raw = yield* sql(() => db.prepare(select + " WHERE id = ?").get(key))
    const current = raw === undefined ? undefined : yield* decode(raw)
    const { row, write } = yield* plan(request, key, current)
    if (write) {
      const { id, title, body, state, revision, initial } = row
      const result = yield* sql(() =>
        request._tag === "Create"
          ? db
              .prepare(
                "INSERT INTO tickets (title, body, state, revision, id, initial) VALUES (?,?,?,?,?,?)",
              )
              .run(title, body, state, revision, id, initial)
          : db
              .prepare("UPDATE tickets SET title=?, body=?, state=?, revision=? WHERE id=?")
              .run(title, body, state, revision, id),
      )
      if (result.changes !== 1) return yield* Effect.fail("Conflict" as const)
    }
    yield* exec(db, "COMMIT")
    return { _tag: "Saved", ticket: ticket(row) } as const
  })

export const sqlite = (folder: string, request: TrackerRequest, key: string) =>
  Effect.gen(function* () {
    const file = join(folder, "tickets.sqlite")
    const info = yield* regularFile(file)
    if (info?.size === 0) return yield* Effect.fail(corrupt())
    for (const suffix of ["-journal", "-wal", "-shm"]) yield* regularFile(file + suffix)
    const driver = yield* Effect.tryPromise({
      try: () => import("node:sqlite"),
      catch: () => "Unsupported" as const,
    })
    return yield* Effect.acquireUseRelease(
      sql(() => new driver.DatabaseSync(file)),
      (db) =>
        Effect.gen(function* () {
          yield* exec(db, "PRAGMA trusted_schema = OFF")
          if (info === undefined) yield* exec(db, create)
          return yield* execute(db, request, key)
        }),
      (db) =>
        sql(() => {
          db.close()
        }),
    )
  })
