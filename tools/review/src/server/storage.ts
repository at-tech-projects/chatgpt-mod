import { Database } from "bun:sqlite"

import type { Shot } from "../model.ts"
import { maintenance } from "./maintenance.ts"
import type { Capture } from "./report.ts"
import { sessions } from "./sessions.ts"

export const storage = (file: string) => {
  // Hold a separate SQLite write lock so the review database can still commit normally.
  const lock = new Database(file === ":memory:" ? file : file + ".lock", { create: true })
  try {
    lock.run("BEGIN IMMEDIATE")
  } catch (cause) {
    lock.close()
    throw new Error("Cannot lock review catalogue. Stop any other Atelier server first.", { cause })
  }
  try {
    const db = new Database(file, { create: true, strict: true })
    try {
      return openStore(db, lock)
    } catch (error) {
      db.close(true)
      throw error
    }
  } catch (error) {
    lock.close()
    throw error
  }
}
const openStore = (db: Database, lock: Database) => {
  db.run(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS images(hash TEXT PRIMARY KEY, png BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS versions(id TEXT, hash TEXT, PRIMARY KEY(id,hash));
 CREATE TABLE IF NOT EXISTS history(id TEXT,revision INTEGER, time TEXT, hash TEXT, body TEXT, PRIMARY KEY(id,revision));`)
  const collection = sessions(db)
  const register = catalogFor(db)
  let current: Shot[] = []
  let generation = crypto.randomUUID()
  return {
    ...collection,
    ...maintenance(db, collection, () => ({ current, generation })),
    catalog: (rows: Capture[]) => {
      const shots = register(rows)
      collection.init(shots)
      current = shots
      generation = crypto.randomUUID()
      return shots
    },
    image: (hash: string) =>
      db.query<{ png: Uint8Array }, [string]>("SELECT png FROM images WHERE hash=?").get(hash)?.png,
    close: () => {
      // Finalize prepared statements before Windows tries to remove the database file.
      try {
        db.close(true)
      } finally {
        lock.close(true)
      }
    },
  }
}
const catalogFor = (db: Database) => {
  const previous = db.query<{ hash: string }, [string, string]>(
    "SELECT hash FROM versions WHERE id=? AND hash!=? ORDER BY rowid DESC LIMIT 1",
  )
  const insert = db.prepare("INSERT OR IGNORE INTO images VALUES(?,?)")
  const version = db.prepare("INSERT OR REPLACE INTO versions VALUES(?,?)")
  return db.transaction((rows: Capture[]) =>
    rows.map(({ shot, image }) => {
      insert.run(shot.hash, image)
      version.run(shot.id, shot.hash)
      return { ...shot, previous: previous.get(shot.id, shot.hash)?.hash ?? null }
    }),
  )
}
