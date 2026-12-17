import type { Database } from "bun:sqlite"

import { Schema } from "effect"

import { type Manage, type RequestData, Session } from "../core/contracts.ts"
import { type Stored, apply, manage, publicInfo, fresh, state } from "../core/session.ts"
import { blank, history, Timeline } from "../core/timeline.ts"
import { Review, type Shot } from "../model.ts"

const parse = Schema.decodeSync(
  Schema.fromJsonString(Schema.Struct({ ...Session.fields, doc: Timeline, token: Schema.String })),
)
const legacy = Schema.decodeSync(Schema.fromJsonString(Review))
type Old = { id: string; time: string; hash: string; body: string; revision: number }

const migrate = (db: Database, scope: string, shots: Shot[], exists: boolean) => {
  const ids = new Set(shots.map((s) => s.id))
  const rows = db
    .query<Old, []>("SELECT * FROM history ORDER BY time,rowid")
    .all()
    .filter((r) => ids.has(r.id))
  if (exists && rows.length === 0) return
  const steps = rows.map(({ id, body, ...row }) => ({
    label: "Import",
    changes: { [id]: { ...row, review: legacy(body) } },
  }))
  for (const id of new Set(rows.map((r) => r.id))) db.run("DELETE FROM history WHERE id=?", [id])
  const name = exists ? "Retours récupérés" : "Revue initiale"
  return {
    ...fresh(scope, name, crypto.randomUUID(), new Date().toISOString(), {
      ...blank(),
      steps,
      cursor: steps.length,
    }),
    revision: steps.length,
  }
}

const repository = (db: Database) => {
  db.run("CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
  const all = () =>
    db
      .query<{ payload: string }, []>("SELECT payload FROM sessions ORDER BY rowid")
      .all()
      .map((row) => parse(row.payload))
  const get = (id: string) => {
    const row = db
      .query<{ payload: string }, [string]>("SELECT payload FROM sessions WHERE id=?")
      .get(id)
    return row ? parse(row.payload) : undefined
  }
  const put = (s: Stored) => {
    db.run(
      "INSERT INTO sessions VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
      [s.id, JSON.stringify(s)],
    )
    return s
  }
  const init = (shots: Shot[]) => {
    const existing = new Set(all().map((s) => s.scope))
    for (const [scope, group] of Map.groupBy(shots, (s) => s.plugin)) {
      const initial = migrate(db, scope, group, existing.has(scope))
      if (initial) put(initial)
    }
  }
  return { get, put, all, init: db.transaction(init) }
}
export const sessions = (db: Database) => {
  const { get, put, all, init } = repository(db)
  return {
    all,
    init,
    scope: (id: string) =>
      db
        .query<{ scope: string }, [string]>(
          "SELECT json_extract(payload, '$.scope') AS scope FROM sessions WHERE id=?",
        )
        .get(id)?.scope,
    list: () => all().map(publicInfo),
    read: (id: string) => {
      const s = get(id)
      return s ? state(s) : null
    },
    history: (id: string, key: string) => history(get(id)?.doc ?? blank(), key),
    act: db.transaction((req: RequestData, validate?: () => boolean) => {
      const row = get(req.session)
      if (!row || row.archived) return null
      if (req.token === row.token) return state(row)
      if (validate && !validate()) return
      if (row.revision !== req.revision) return null
      const revision = row.revision + 1
      const updated = new Date().toISOString()
      const doc = apply(row.doc, req.action, revision, updated)
      return state(put({ ...row, doc, revision, updated, token: req.token }))
    }),
    manage: db.transaction((op: Manage) => {
      const row = get(op.session)
      if (!row || row.revision !== op.revision) return null
      const next = manage(row, op, all(), crypto.randomUUID(), new Date().toISOString())
      if (!next) return null
      if (op.kind !== "delete") return publicInfo(put(next))
      db.run("DELETE FROM sessions WHERE id=?", [row.id])
      return (
        all()
          .map(publicInfo)
          .find((s) => s.scope === row.scope && !s.archived) ?? null
      )
    }),
  }
}
