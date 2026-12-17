import type { Database } from "bun:sqlite"

import type { Shot } from "../model.ts"
import type { sessions } from "./sessions.ts"

type Collection = ReturnType<typeof sessions>
const unused = (db: Database, collection: Collection, shots: Shot[]) => {
  const used = new Set(shots.flatMap((s) => [s.hash, s.previous]))
  for (const { doc } of collection.all()) {
    for (const changes of [doc.base, ...doc.steps.map((s) => s.changes)])
      for (const entry of Object.values(changes)) used.add(entry.hash)
  }
  for (const row of db.query<{ hash: string }, []>("SELECT DISTINCT hash FROM history").all())
    used.add(row.hash)
  return db
    .query<{ hash: string }, []>("SELECT hash FROM images")
    .all()
    .filter((r) => !used.has(r.hash))
}
export const maintenance = (
  db: Database,
  collection: Collection,
  catalogue: () => { current: Shot[]; generation: string },
) => {
  const status = (shots: Shot[]) => {
    const list = collection.list()
    const png =
      db.query<{ size: number }, []>("SELECT coalesce(sum(length(png)),0) size FROM images").get()
        ?.size ?? 0
    return {
      sessions: list.length,
      png,
      unused: unused(db, collection, shots).length,
      stamp: Bun.hash(JSON.stringify([catalogue().generation, list])).toString(),
    }
  }
  const clear = db.transaction((shots: Shot[], stamp: string, purge: boolean) => {
    if (shots !== catalogue().current || status(shots).stamp !== stamp) return false
    if (purge) {
      db.run("DELETE FROM sessions")
      db.run("DELETE FROM history")
      collection.init(shots)
    }
    for (const { hash } of unused(db, collection, shots)) {
      db.run("DELETE FROM versions WHERE hash=?", [hash])
      db.run("DELETE FROM images WHERE hash=?", [hash])
    }
    return true
  })
  const clean = (shots: Shot[], stamp: string, purge: boolean) => {
    if (!clear(shots, stamp, purge)) return false
    db.run("VACUUM")
    db.run("PRAGMA wal_checkpoint(TRUNCATE)")
    return true
  }
  return { backup: () => new Uint8Array(db.serialize()), status, clean }
}
