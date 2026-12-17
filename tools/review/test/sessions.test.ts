import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"

import type { Action } from "../src/core/contracts.ts"
import { blank, edit, entries, move } from "../src/core/timeline.ts"
import { reviewed } from "../src/export/selection.ts"
import { current, type Save } from "../src/model.ts"
import { captures } from "../src/server/report.ts"
import { sessions } from "../src/server/sessions.ts"
import { storage } from "../src/server/storage.ts"

const image =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
const results = [
  { status: "passed", attachments: [{ name: "image", contentType: "image/png", body: image }] },
]
const specs = ["alpha", "beta"].flatMap((scope) =>
  ["dark", "light"].map((theme) => ({
    file: "plugins/" + scope + "/test/playwright/Card.component.pw.ts",
    title: "Card · " + theme,
    tests: [{ results }],
  })),
)
const rows = captures({ suites: [{ specs }] }, () => "", "")
const [a, b] = rows
if (!a || !b) throw new Error("Missing views")
const dark = a.shot,
  light = b.shot
const value = (body: string, id = dark.id): Save => ({
  id,
  hash: dark.hash,
  revision: 0,
  review: {
    decision: "change",
    notes: [{ id: "note", body, both: false, priority: "Haute", zone: null }],
  },
})
const open = () => {
  const db = storage(":memory:")
  const shots = db.catalog(rows)
  const [initial, other] = db.list()
  if (!initial || !other) throw new Error("Missing sessions")
  const id = initial.id
  const run = (action: Action, session = id) => {
    const revision = db.read(session)?.session.revision ?? 0
    return db.act({ session, revision, token: crypto.randomUUID(), action })
  }
  return { db, shots, id, other, run }
}
test("group typing but keep creation and changes after undo independent", () => {
  const add = edit(blank(), value(""), 1, "2026-01-01T10:00:00Z")
  const text = edit(add, value("A"), 2, "2026-01-01T10:00:01Z")
  const more = edit(text, value("AB"), 3, "2026-01-01T10:00:01.100Z")
  const undone = move(more, -1)
  expect(entries(undone)[dark.id]?.review.notes[0]?.body).toBe("")
  expect(entries(move(undone, 1))[dark.id]?.review.notes[0]?.body).toBe("AB")
  const branch = edit(undone, value("C"), 4, "2026-01-01T10:00:02Z")
  expect(move(branch, 1)).toBe(branch)
  expect(entries(branch)[dark.id]?.review.notes[0]?.body).toBe("C")
})

test("typing back to the original text leaves no extra undo step", () => {
  const created = edit(blank(), value("A"), 1, "2026-01-01T10:00:00Z")
  const typed = edit(created, value("AB"), 2, "2026-01-01T10:00:01Z")
  const reverted = edit(typed, value("A"), 3, "2026-01-01T10:00:01.100Z")
  expect(reverted).toEqual(created)
  expect(entries(move(reverted, -1))).toEqual({})
})

test("saving the untouched default preserves redo while clearing feedback remains undoable", () => {
  const saved = edit(blank(), value("first"), 1, "first")
  const undone = move(saved, -1)
  const empty: Save = { ...value(""), review: { decision: "pending", notes: [] } }
  const unchanged = edit(undone, empty, 3, "empty")
  expect(unchanged).toBe(undone)
  const redone = move(unchanged, 1)
  expect(redone).toEqual(saved)
  const cleared = edit(redone, empty, 5, "clear")
  expect(entries(cleared)[dark.id]?.review).toEqual(empty.review)
  expect(entries(move(cleared, -1))).toEqual(entries(saved))
})

test("restoring the same approval after re-inclusion preserves redo", () => {
  const { db, id, run } = open()
  try {
    const save: Save = { ...value(""), review: { decision: "approved", notes: [] } }
    run({ kind: "edit", save })
    run({ kind: "exclude", ids: [dark.id] })
    run({ kind: "include", ids: [dark.id] })
    run({ kind: "edit", save: { ...save, review: { decision: "remove", notes: [] } } })
    expect(run({ kind: "undo" })?.entries[dark.id]?.review.decision).toBe("approved")
    const original = db.history(id, dark.id).at(-1)
    if (!original) throw new Error("Missing approval")
    run({ kind: "edit", save: { ...save, review: original.review, restore: true } })
    expect(run({ kind: "redo" })?.entries[dark.id]?.review.decision).toBe("remove")
  } finally {
    db.close()
  }
})

const checkReset = (run: ReturnType<typeof open>["run"]) => {
  run({ kind: "resetAll" })
  expect(run({ kind: "undo" })?.entries[dark.id]?.review.notes[0]?.body).toBe("first")
  expect(run({ kind: "redo" })?.entries[light.id]?.review.notes).toEqual([])
}
test("multi-view reset, exclusion and global undo stay within their session", () => {
  const { db, id, other, run, shots } = open()
  try {
    run({ kind: "edit", save: value("first") })
    run({ kind: "edit", save: value("second", light.id) })
    const copy = db.manage({ session: id, revision: 2, kind: "duplicate", name: "QA" })
    if (!copy) throw new Error("Missing duplicate")
    expect(db.read(copy.id)?.undo).toBe("")
    run({ kind: "exclude", ids: [dark.id] })
    const state = db.read(id)
    if (!state) throw new Error("Missing state")
    const items = reviewed(
      { shots, read: (s) => current(state.entries[s.id], s), snapshot: () => state },
      "alpha",
    )
    expect(items.map((i) => i.shot.id)).toEqual([light.id])
    run({ kind: "reset", ids: [dark.id, light.id] })
    const reset = db.read(id)
    expect(reset).toMatchObject({ entries: { [dark.id]: { review: { notes: [] } } } })
    expect(reset?.entries[light.id]?.review.decision).toBe("pending")
    const restored = run({ kind: "undo" })
    expect(restored?.entries[dark.id]?.review.excluded).toBe(true)
    expect(restored).toMatchObject({
      entries: { [light.id]: { review: { notes: [{ body: "second" }] } } },
    })
    checkReset(run)
    expect(db.read(copy.id)).toMatchObject({
      entries: { [light.id]: { review: { notes: [{ body: "second" }] } } },
    })
    expect(db.read(other.id)?.entries).toEqual({})
  } finally {
    db.close()
  }
})

test("protect archives and the last active session, preserve independent revisions", () => {
  const { db, id, run } = open()
  try {
    expect(db.manage({ session: id, revision: 0, kind: "archive" })).toBeNull()
    const other = db.manage({ session: id, revision: 0, kind: "create", name: "Design" })
    if (!other) throw new Error()
    expect(db.read(other.id)?.entries).toEqual({})
    expect(db.manage({ session: id, revision: 0, kind: "rename", name: " QA " })?.name).toBe("QA")
    expect(db.manage({ session: id, revision: 0, kind: "delete" })).toBeNull()
    db.manage({ session: id, revision: 1, kind: "archive" })
    expect(db.manage({ session: id, revision: 2, kind: "rename", name: "Blocked" })).toBeNull()
    expect(db.read(id)?.session).toMatchObject({ name: "QA", revision: 2, archived: true })
    expect(run({ kind: "edit", save: value("blocked") })).toBeNull()
    expect(db.manage({ session: other.id, revision: 0, kind: "delete" })).toBeNull()
    expect(db.manage({ session: id, revision: 2, kind: "restore" })?.archived).toBe(false)
    db.manage({ session: id, revision: 3, kind: "delete" })
    expect(db.read(id)).toBeNull()
  } finally {
    db.close()
  }
})

test("legacy history migrates once and undo survives reopening a serialized database", () => {
  const db = new Database(":memory:")
  db.run("CREATE TABLE history(id TEXT,revision INTEGER,time TEXT, hash TEXT, body TEXT)")
  for (const n of [1, 2])
    db.run("INSERT INTO history VALUES(?,?,?,?,?)", [
      dark.id,
      n,
      String(n),
      dark.hash,
      JSON.stringify(value(String(n)).review),
    ])
  const collection = sessions(db)
  collection.init([dark])
  collection.init([dark])
  const [first] = collection.list()
  if (!first) throw new Error()
  expect(collection.list()).toHaveLength(1)
  expect(collection.history(first.id, dark.id)).toHaveLength(2)
  collection.act({ session: first.id, token: "one", action: { kind: "undo" }, revision: 2 })
  const copy = Database.deserialize(db.serialize())
  db.close()
  try {
    const restored = sessions(copy)
    expect(restored.read(first.id)?.entries[dark.id]?.review.notes[0]?.body).toBe("1")
    expect(
      restored.act({ session: first.id, revision: 3, token: "two", action: { kind: "redo" } })
        ?.entries[dark.id]?.review.notes[0]?.body,
    ).toBe("2")
  } finally {
    copy.close()
  }
})

test("cleaning keeps historical images, verifies the preview and recreates clean sessions", () => {
  const { db, id, run } = open()
  try {
    const shots = db.catalog([{ ...a, shot: { ...dark, id: "old", hash: "old" } }])
    run({ kind: "edit", save: value("note") })
    const status = db.status(shots)
    run({ kind: "undo" })
    expect(db.clean(shots, status.stamp, true)).toBe(false)
    expect(db.clean(shots, db.status(shots).stamp, false)).toBe(true)
    expect(db.image(dark.hash)).toBeDefined()
    const backup = db.backup()
    expect(backup.byteLength).toBeGreaterThan(0)
    expect(db.clean(shots, db.status(shots).stamp, true)).toBe(true)
    expect(db.read(id)).toBeNull()
    expect(db.image(dark.hash)).toBeUndefined()
    expect(db.image("old")).toBeDefined()
    expect(db.list()).toHaveLength(1)
  } finally {
    db.close()
  }
})

test("empty reviews lose exclusions on edit and when reading old entries", () => {
  const { db, run } = open()
  const review = { decision: "pending", notes: [], excluded: true } as const
  try {
    run({ kind: "edit", save: value("last") })
    run({ kind: "exclude", ids: [dark.id] })
    const cleared = run({ kind: "edit", save: { ...value(""), review } })
    expect(cleared?.entries[dark.id]?.review.excluded).toBeUndefined()
    expect(run({ kind: "resetAll" })?.entries[dark.id]?.review.excluded).toBeUndefined()
    expect(run({ kind: "undo" })?.entries[dark.id]?.review.excluded).toBe(true)
    const legacy = blank({ [dark.id]: { ...value(""), time: "old", review } })
    expect(entries(legacy)[dark.id]?.review.excluded).toBeUndefined()
  } finally {
    db.close()
  }
})

test("refresh invalidates cleanup even when session metadata stays unchanged", () => {
  const { db, shots } = open()
  try {
    const preview = db.status(shots)
    const fresh = db.catalog([{ ...a, shot: { ...dark, hash: "fresh" } }])
    expect(db.clean(shots, preview.stamp, false)).toBe(false)
    expect(db.clean(shots, db.status(shots).stamp, true)).toBe(false)
    expect(db.clean(fresh, db.status(fresh).stamp, false)).toBe(true)
    expect(db.image("fresh")).toBeDefined()
    expect(db.image(dark.hash)).toBeDefined()
  } finally {
    db.close()
  }
})

test("only one server owns a database until close", async () => {
  const path = import.meta.dir + "/" + crypto.randomUUID() + ".sqlite"
  const db = storage(path)
  try {
    try {
      db.catalog(rows)
      expect(() => storage(path)).toThrow("Cannot lock")
    } finally {
      db.close()
    }
    const reopened = storage(path)
    try {
      expect(reopened.image(dark.hash)).toBeDefined()
    } finally {
      reopened.close()
    }
  } finally {
    await Bun.file(path).unlink()
    await Bun.file(path + ".lock").unlink()
    await Promise.all(
      ["-shm", "-wal"].map(async (suffix) => {
        const file = Bun.file(path + suffix)
        if (await file.exists()) await file.unlink()
      }),
    )
  }
})
test("restoring a comment separates typing on both sides of the restoration", () => {
  const created = edit(blank(), value("first"), 1, "2026-01-01T10:00:00Z")
  const typed = edit(created, value("second"), 2, "2026-01-01T10:00:00.100Z")
  const restored = edit(typed, { ...value("first"), restore: true }, 3, "2026-01-01T10:00:00.200Z")
  const next = edit(restored, value("third"), 4, "2026-01-01T10:00:00.300Z")
  const undo = move(next, -1)
  expect(entries(undo)[dark.id]?.revision).toBe(3)
  expect(entries(move(undo, -1))[dark.id]?.review.notes[0]?.body).toBe("second")
})
