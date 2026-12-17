import { expect, test } from "bun:test"

import { prompt } from "../src/export/prompt.ts"
import { box, current, pixels, type Review } from "../src/model.ts"
import { api } from "../src/server/http.ts"
import { captures } from "../src/server/report.ts"
import { storage } from "../src/server/storage.ts"

const image =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
const file = "plugins/notes/test/playwright/Panel.component.pw.ts"
const report = (theme: string) => ({
  file,
  title: "Panel · Notes · " + theme,
  tests: [
    {
      results: [
        {
          status: "passed",
          attachments: [
            { name: "image", contentType: "image/png", body: image },
            { name: "review-target", contentType: "text/plain", body: btoa("heading") },
            {
              name: "review-bounds",
              contentType: "application/json",
              body: btoa(JSON.stringify({ x: -0.25, y: 0.5, width: 1, height: 1 })),
            },
            { name: "review-aria", contentType: "text/plain", body: btoa("button Save") },
          ],
        },
      ],
    },
  ],
})
const rows = captures(
  { suites: [{ specs: [], suites: [{ specs: [report("dark"), report("light")] }] }] },
  () => "plugins/notes/src/panel.tsx",
  "2026-01-01",
)
const first = rows[0]
if (!first) throw new Error("Missing test fixture")
const { shot } = first
const zone = box({ x: 0.75, y: 0.8 }, { x: 0.25, y: 0.2 })
const review: Review = {
  decision: "change",
  notes: [{ id: "1", zone, priority: "Haute", both: true, body: "Aligner le titre" }],
}
const save = { id: shot.id, hash: shot.hash, review, revision: 0 }

test("group theme variants without merging their decisions", () => {
  expect(shot.plugin).toBe("notes")
  expect(shot.target).toBe("heading")
  expect(rows[1]?.shot.group).toBe(shot.group)
  expect(rows[1]?.shot.id).not.toBe(shot.id)
  expect(shot.width).toBe(1)
  expect(shot.bounds).toEqual({ x: 0, y: 0.5, w: 0.75, h: 0.5 })
  expect(() => captures({ suites: [] }, () => "", "")).toThrow("No successful")
  expect(() =>
    captures({ suites: [{ specs: [report("dark"), report("dark")] }] }, () => "", ""),
  ).toThrow("Duplicate")
})

test("retries are idempotent and edits from a stale tab cannot overwrite the history", () => {
  const db = storage(":memory:")
  try {
    db.catalog(rows)
    const session = db.list()[0]?.id ?? ""
    const request = (saveValue: typeof save, token: string) => ({
      session,
      revision: saveValue.revision,
      token,
      action: { kind: "edit" as const, save: saveValue },
    })
    const initial = db.act(request(save, "one"))
    expect(db.act(request(save, "one"))).toEqual(initial)
    const change = { ...save, review: { ...review, decision: "approved" as const } }
    expect(db.act(request(change, "two"))).toBeNull()
    expect(db.act(request({ ...change, revision: 1 }, "two"))?.session.revision).toBe(2)
    expect(db.history(session, shot.id).map((r) => r.review.decision)).toEqual([
      "approved",
      "change",
    ])
    const entry = db.read(session)?.entries[shot.id]
    expect(current(entry, shot).decision).toBe("approved")
    const [after] = db.catalog([{ ...first, shot: { ...shot, hash: "new" } }])
    if (!after) throw new Error("Missing updated image")
    expect(after.previous).toBe(shot.hash)
    expect(db.image(shot.hash)).toEqual(first.image)
    expect(current(entry, after).decision).toBe("pending")
    expect(db.catalog([{ ...first, shot: after }])[0]?.previous).toBe(shot.hash)
  } finally {
    db.close()
  }
})

test("a committed save can be replayed after its capture changes", async () => {
  const db = storage(":memory:")
  const origin = "http://127.0.0.1:4176"
  try {
    const initial = api(db, db.catalog(rows), "unused", origin)
    const session = db.list()[0]?.id
    const send = (handle: typeof initial, token: string, revision: number) =>
      handle(
        new Request(origin + "/save", {
          method: "POST",
          headers: { Host: new URL(origin).host, Origin: origin, "X-Review": "1" },
          body: JSON.stringify({ session, revision, token, action: { kind: "edit", save } }),
        }),
      )
    const committed = await send(initial, "one", 0)
    expect(committed.status).toBe(200)
    const changed = db.catalog([{ ...first, shot: { ...shot, hash: "new" } }])
    const refreshed = api(db, changed, "unused", origin)
    const replay = await send(refreshed, "one", 0)
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual(await committed.json())
    expect((await send(refreshed, "two", 1)).status).toBe(400)
    expect(db.list()[0]?.revision).toBe(1)
  } finally {
    db.close()
  }
})

test("reject foreign writes, unknown captures and invalid coordinates before persisting a review", async () => {
  const db = storage(":memory:")
  const origin = "http://127.0.0.1:4176"
  const handle = api(db, db.catalog(rows), "unused", origin)
  const session = db.list()[0]?.id ?? ""
  const send = (value: unknown, from = origin) =>
    handle(
      new Request(origin + "/save", {
        method: "POST",
        headers: { Host: "127.0.0.1:4176", Origin: from, "X-Review": "1" },
        body: JSON.stringify({
          session,
          revision: 0,
          token: "one",
          action: { kind: "edit", save: value },
        }),
      }),
    )
  try {
    expect((await send(save, "https://other.invalid")).status).toBe(403)
    expect((await send({ ...save, hash: "stale" })).status).toBe(400)
    expect(
      (
        await send({
          ...save,
          review: { ...review, notes: [{ ...review.notes[0], zone: { ...zone, x: -2 } }] },
        })
      ).status,
    ).toBe(400)
    expect(db.history(session, shot.id)).toHaveLength(0)
    expect((await send(save)).status).toBe(200)
    const response = await handle(
      new Request(origin + "/feedback?plugin=notes", { headers: { Host: "127.0.0.1:4176" } }),
    )
    expect(await response.text()).toContain("Aligner le titre")
  } finally {
    db.close()
  }
})

test("prompt connects numbered crops, scope and original pixels to the exact test", () => {
  expect(pixels(zone, 960, 800)).toEqual({ x: 240, y: 160, width: 480, height: 480 })
  const result = prompt([
    { shot: { ...shot, width: 960, height: 800, previous: "old" }, review, alternate: shot },
  ])
  for (const part of [
    "001/original.png",
    "001/cible.png",
    "001/annote.png",
    "001/avant.png",
    "001/autre-theme.png",
    "001/zone-1.png",
    "Haute",
    "deux thèmes",
    "Aligner le titre",
    "x=240",
    "heading",
    "button Save",
    shot.source,
    file,
  ])
    expect(result).toContain(part)
})

test("an isolated attachment has independent coordinates and history while preserving the original ID", () => {
  const spec = report("dark")
  const attachments = spec.tests[0]?.results[0]?.attachments
  if (!attachments) throw new Error("Missing attachments")
  const meta = {
    name: "Panel",
    source: "plugins/notes/src/panel.tsx",
    url: "scene",
    selector: "dialog",
    aria: "heading",
    context: { size: "13px" },
    isolated: { size: "14px" },
  }
  attachments.push(
    { name: "review-isolated", contentType: "image/png", body: image },
    { name: "review-component", contentType: "application/json", body: btoa(JSON.stringify(meta)) },
  )
  const records = captures({ suites: [{ specs: [spec] }] }, () => "", "now")
  const [context, solo] = records.map((r) => r.shot)
  if (!context || !solo) throw new Error("Missing paired capture")
  expect(context.id).toBe(shot.id)
  expect(solo.id).not.toBe(context.id)
  expect(solo.group).toBe(context.group)
  expect(solo.bounds).toBeNull()
  expect(solo.target).toBe("dialog")
  expect(solo.aria).toBe("heading")
  expect(context.aria).toBe("button Save")
  expect(context.appearance).toContain("13px")
  expect(solo.appearance).toContain("14px")
  const db = storage(":memory:")
  try {
    db.catalog(records)
    const session = db.list()[0]?.id ?? ""
    db.act({ session, revision: 0, token: "one", action: { kind: "edit", save } })
    expect(db.read(session)?.entries[solo.id]).toBeUndefined()
    const message = prompt([{ shot: solo, review, companion: context }])
    expect(message).toContain("contexte.png")
    expect(message).toContain("Panel")
  } finally {
    db.close()
  }
})

test("a missing project hides its sessions until it returns", async () => {
  const db = storage(":memory:")
  const origin = "http://127.0.0.1:4176"
  try {
    const other = { ...first, shot: { ...shot, id: "other", plugin: "other" } }
    db.catalog([...rows, other])
    const [old, active] = db.list()
    if (!old || !active) throw new Error("Missing sessions")
    db.act({ session: old.id, revision: 0, token: "one", action: { kind: "edit", save } })
    const stale = { session: old.id, revision: 1 }
    expect(db.manage({ ...stale, kind: "create", name: "QA" })).toBeTruthy()
    const handle = api(db, db.catalog([other]), "unused", origin)
    const get = (query: string) =>
      handle(new Request(origin + "/data" + query, { headers: { Host: new URL(origin).host } }))
    expect((await get("?session=" + old.id)).status).toBe(404)
    const post = (path: string, command: object) =>
      handle(
        new Request(origin + path, {
          method: "POST",
          headers: { Host: new URL(origin).host, Origin: origin, "X-Review": "1" },
          body: JSON.stringify({ ...stale, ...command }),
        }),
      )
    expect((await post("/save", { token: "two", action: { kind: "undo" } })).status).toBe(404)
    expect((await post("/sessions", { kind: "delete" })).status).toBe(404)
    expect((await get("?session=unknown")).status).toBe(404)
    expect((await get("?plugin=notes")).status).toBe(404)
    expect(await (await get("")).json()).toMatchObject({
      sessions: [active],
      state: { session: active },
    })
    db.catalog(rows)
    expect(db.read(old.id)?.entries[shot.id]?.review).toEqual(review)
  } finally {
    db.close()
  }
})

test("autosave and history access only the requested session", async () => {
  const db = storage(":memory:")
  const origin = "http://127.0.0.1:4176"
  try {
    const handle = api(
      {
        ...db,
        read: () => {
          throw new Error("Unexpected session state read")
        },
        list: () => {
          throw new Error("Unexpected session scan")
        },
      },
      db.catalog(rows),
      "unused",
      origin,
    )
    const send = (session: string) =>
      handle(
        new Request(origin + "/save", {
          method: "POST",
          headers: { Host: new URL(origin).host, Origin: origin, "X-Review": "1" },
          body: JSON.stringify({
            session,
            revision: 0,
            token: "one",
            action: { kind: "edit", save },
          }),
        }),
      )
    expect((await send("missing")).status).toBe(404)
    const session = db.list()[0]?.id ?? ""
    expect((await send(session)).status).toBe(200)
    const history = (id: string) =>
      handle(
        new Request(origin + "/history/" + shot.id + "?session=" + id, {
          headers: { Host: new URL(origin).host },
        }),
      )
    expect((await history("missing")).status).toBe(404)
    const response = await history(session)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(db.history(session, shot.id))
  } finally {
    db.close()
  }
})

test("management distinguishes invalid requests from conflicts and forbidden operations", async () => {
  const db = storage(":memory:")
  const origin = "http://127.0.0.1:4176"
  try {
    const handle = api(db, db.catalog(rows), "unused", origin)
    const send = (body: string) =>
      handle(
        new Request(origin + "/sessions", {
          method: "POST",
          headers: { Host: new URL(origin).host, Origin: origin, "X-Review": "1" },
          body,
        }),
      )
    const command = { session: db.list()[0]?.id, revision: 0, kind: "rename" }
    expect((await send("{")).status).toBe(400)
    expect((await send("{}")).status).toBe(400)
    expect((await send(JSON.stringify(command))).status).toBe(400)
    expect((await send(JSON.stringify({ ...command, name: "   " }))).status).toBe(400)
    expect((await send(JSON.stringify({ ...command, name: "QA", revision: 1 }))).status).toBe(409)
    expect((await send(JSON.stringify({ ...command, kind: "archive" }))).status).toBe(409)
    expect((await send(JSON.stringify({ ...command, name: "QA" }))).status).toBe(200)
  } finally {
    db.close()
  }
})
