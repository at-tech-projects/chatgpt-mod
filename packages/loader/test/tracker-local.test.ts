import { expect, test } from "bun:test"
import { strict as assert } from "node:assert"
import { link, mkdir, readFile, readdir, rmdir, symlink, unlink, writeFile } from "node:fs/promises"
import { join, sep } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { create, list, page, saved, target, temporaryTracker } from "./tracker-fixture.ts"

const conflict = { _tag: "Error", code: "Conflict" } as const
const unavailable = { _tag: "Error", code: "Unavailable" } as const
const corrupt = { _tag: "Error", code: "Corrupt" } as const
const invalid = { _tag: "Error", code: "InvalidRequest" } as const

for (const kind of ["sqlite", "markdown"] as const) {
  const source = { kind }
  const add = { ...create, source }
  const read = { ...list, source }

  test(
    kind + " persists a single creation, scopes it and rejects stale concurrent edits",
    async () => {
      await using t = await temporaryTracker()
      expect(page(await t.send(read)).tickets).toEqual([])
      const [one, two] = await Promise.all([t.send(add), t.send(add)])
      const ticket = saved(one)
      // These IDs address existing tickets on disk. A change would orphan them on upgrade.
      expect(ticket.id).toBe(
        kind === "sqlite" ? "c3da38f1b2b4d4a00c090be72ca7410f" : "c2f4342324627894db9f3a382de0ff53",
      )
      expect(two).toEqual(one)
      expect(ticket).toMatchObject({ title: add.title, body: add.body, state: "open" })
      expect(await t.send({ ...add, title: "different" })).toEqual(conflict)
      expect(await t.send({ ...add, body: "\uD800" })).toEqual(invalid)
      expect(page(await t.send(read)).tickets).toEqual([ticket])
      expect(page(await t.send({ ...read, projectId: "other" })).tickets).toEqual([])
      expect(page(await t.send({ ...read, plugin: "other" })).tickets).toEqual([])
      const otherKind = kind === "sqlite" ? "markdown" : "sqlite"
      expect(page(await t.send({ ...read, source: { kind: otherKind } })).tickets).toEqual([])
      const other = saved(await t.send({ ...add, projectId: "other" }))
      expect(other.id).not.toBe(ticket.id)
      const update = { _tag: "Update", ...target, source, ...ticket, state: "closed" } as const
      expect(await t.send({ ...update, projectId: "other" })).toEqual(conflict)
      const edits = await Promise.all(["a", "b"].map((body) => t.send({ ...update, body })))
      expect(edits).toContainEqual(conflict)
      const result = edits.find((reply) => reply._tag === "Saved")
      assert.ok(result !== undefined)
      const winner = result.ticket
      expect(winner.state).toBe("closed")
      expect(winner.version).not.toBe(ticket.version)
      expect(winner.id).toBe(ticket.id)
      expect(page(await t.send(read)).tickets).toEqual([winner])
      expect(saved(await t.send(add))).toEqual(winner)
      expect(await t.send(update)).toEqual(conflict)
      expect(await t.send({ ...update, id: "../config.json" })).toEqual(invalid)
      expect(await t.send({ ...read, cursor: "../../" })).toEqual(invalid)
      expect(await t.send({ ...read, plugin: "../escape" })).toEqual(invalid)
      expect(await readdir(t.root)).toEqual(["config.json.trackers"])
    },
  )

  test(
    kind + " paginates without gaps or duplicates and treats project IDs as opaque",
    async () => {
      await using t = await temporaryTracker()
      const ids = await Promise.all(
        Array.from(
          { length: 51 },
          async (_, i) => saved(await t.send({ ...add, requestId: String(i) })).id,
        ),
      )
      const first = page(await t.send(read))
      expect(first.nextCursor).toBe(first.tickets.at(-1)?.id ?? null)
      const second = page(await t.send({ ...read, cursor: first.nextCursor }))
      expect(second.nextCursor).toBeNull()
      expect([...first.tickets, ...second.tickets].map((ticket) => ticket.id)).toEqual(
        ids.toSorted(),
      )
      const [last] = second.tickets
      assert.ok(last !== undefined)
      const files = await t.files()
      if (kind === "markdown") {
        const file = files.find((path) => path.endsWith(last.id + ".md"))
        assert.ok(file !== undefined)
        await writeFile(file, "broken")
      } else {
        const [file] = files
        assert.ok(file !== undefined)
        const db = new DatabaseSync(file)
        try {
          db.prepare("UPDATE tickets SET title = '' WHERE id = ?").run(last.id)
        } finally {
          db.close()
        }
      }
      expect(await t.send(read)).toEqual(first)
      expect(await t.send({ ...read, cursor: first.nextCursor })).toEqual(corrupt)
      expect(page(await t.send({ ...read, projectId: "C:\\work\\other" })).tickets).toEqual([])
    },
  )

  test(kind + " snapshots the scope and content before any asynchronous work", async () => {
    await using t = await temporaryTracker()
    const request = { ...add, source: { kind }, title: "\uFEFFbefore", body: "" }
    const pending = t.send(request)
    request.projectId = "other"
    request.body = "after"
    const written = saved(await pending)
    expect(written.body).toBe("")
    expect(page(await t.send(read)).tickets).toEqual([written])
    expect(page(await t.send({ ...read, projectId: "other" })).tickets).toEqual([])
  })

  test(
    kind + " rejects malformed identities and unexpected fields before touching disk",
    async () => {
      await using t = await temporaryTracker()
      const extra = { ...add, source: { ...source, repo: "owner/name" } }
      expect(await t.send(extra)).toEqual(invalid)
      expect(await t.send({ ...add, requestId: "\uDFFF" })).toEqual(invalid)
      expect(await t.send({ ...read, projectId: "\uD800" })).toEqual(invalid)
      expect(await readdir(t.root)).toEqual([])
    },
  )

  test(kind + " rejects linked files and refuses to replace damaged data", async () => {
    await using t = await temporaryTracker()
    const ticket = saved(await t.send(add))
    const [file] = await t.files()
    assert.ok(file !== undefined)
    const before = await readFile(file)
    const alias = join(t.root, "outside")
    await link(file, alias)
    expect(await t.send(read)).toEqual(unavailable)
    expect(
      await t.send({ ...target, source, ...ticket, _tag: "Update", body: "overwritten" }),
    ).toEqual(unavailable)
    expect(await readFile(alias)).toEqual(before)
    await unlink(alias)
    await writeFile(file, "broken")
    expect(await t.send(read)).toEqual(corrupt)
    expect(await t.send(add)).toEqual(corrupt)
    expect(await readFile(file, "utf8")).toBe("broken")
  })
}

test("SQLite cannot silently omit an invalid first ID or rewrite malformed text", async () => {
  await using t = await temporaryTracker()
  const source = { kind: "sqlite" } as const
  const ticket = saved(await t.send({ ...create, source }))
  const [file] = await t.files()
  assert.ok(file !== undefined)
  const damage = (statement: string) => {
    const db = new DatabaseSync(file)
    try {
      db.exec(statement)
    } finally {
      db.close()
    }
  }
  damage("UPDATE tickets SET body = CAST(x'ff' AS TEXT)")
  expect(await t.send({ ...list, source })).toEqual(corrupt)
  expect(await t.send({ ...create, source })).toEqual(corrupt)
  damage("UPDATE tickets SET id = '', body = 'valid'")
  expect(await t.send({ ...list, source })).toEqual(corrupt)
  expect(await t.send({ ...target, source, ...ticket, _tag: "Update" })).toEqual(conflict)
})

test("SQLite checks its rollback journal before opening the database", async () => {
  await using t = await temporaryTracker()
  const source = { kind: "sqlite" } as const
  const created = saved(await t.send({ ...create, source }))
  const [file] = await t.files()
  assert.ok(file !== undefined)
  const outside = join(t.root, "outside")
  await writeFile(outside, "unrelated data")
  await link(outside, file + "-journal")
  expect(await t.send({ ...list, source })).toEqual(unavailable)
  expect(await readFile(outside, "utf8")).toBe("unrelated data")
  await unlink(file + "-journal")
  expect(page(await t.send({ ...list, source })).tickets).toEqual([created])
})

test("Markdown is readable, detects external edits and checks identity against the filename", async () => {
  await using t = await temporaryTracker()
  const source = { kind: "markdown" } as const
  const ticket = saved(await t.send({ ...create, source }))
  const [file] = await t.files()
  assert.ok(file !== undefined)
  const original = await readFile(file, "utf8")
  expect(original).toContain("# " + ticket.title + "\n\n" + ticket.body)
  expect(original).toContain("state: open")
  const edited = original.replace(ticket.title, "Revised").replace(ticket.body, "External body")
  await writeFile(file, edited)
  const update = { _tag: "Update", ...target, ...ticket, source, body: "overwritten" } as const
  expect(await t.send(update)).toEqual(conflict)
  expect(await readFile(file, "utf8")).toBe(edited)
  const [fresh] = page(await t.send({ ...list, source })).tickets
  expect(fresh).toMatchObject({ id: ticket.id, title: "Revised", body: "External body" })
  expect(fresh?.version).not.toBe(ticket.version)
  await writeFile(file, edited.replace(ticket.id, "0".repeat(32)))
  expect(await t.send({ ...list, source })).toEqual(corrupt)
  expect(await t.send(update)).toEqual(corrupt)
})

test("a directory junction is rejected before descent, even on first creation", async () => {
  await using t = await temporaryTracker()
  const outside = join(t.root, "outside")
  await mkdir(outside)
  await mkdir(t.folder)
  const junction = join(t.folder, "plugin-notes")
  await symlink(outside, junction, "junction")
  try {
    expect(await t.send({ ...create, source: { kind: "markdown" } })).toEqual(unavailable)
    expect(await t.send({ ...create, source: { kind: "sqlite" } })).toEqual(unavailable)
    expect(await readdir(outside)).toEqual([])
  } finally {
    if (sep === "\\") await rmdir(junction)
    else await unlink(junction)
  }
})
