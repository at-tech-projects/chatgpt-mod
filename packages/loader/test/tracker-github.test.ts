import { expect, test } from "bun:test"
import { strict as assert } from "node:assert"
import { readFile, writeFile } from "node:fs/promises"

import type { TrackerRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { makeTrackerHandler } from "../src/main/trackers/tracker.ts"
import { content, create, list, page, saved, target, temporaryTracker } from "./tracker-fixture.ts"

const source = { kind: "github", repo: "Owner/Notes" } as const
const add = { ...create, source }
const read = { ...list, source }
const issue = {
  ...content,
  number: 12,
  state: "open",
  updated_at: "2026-12-11T00:00:00Z",
  html_url: "https://github.com/Owner/Notes/issues/12",
}
const pr = { ...issue, pull_request: {} }
const denied = { _tag: "Error", code: "PermissionDenied" } as const
const invalid = { _tag: "Error", code: "InvalidRequest" } as const
const conflict = { _tag: "Error", code: "Conflict" } as const
const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
const corrupt = { _tag: "Error", code: "Corrupt" } as const

const response = (status: number, body: unknown, headers = "") => ({
  stdout:
    "HTTP/2.0 " +
    String(status) +
    " Status\r\nContent-Type: application/json\r\n" +
    headers +
    "\r\n" +
    JSON.stringify(body),
  failed: status >= 400,
})

const repo = response(200, { full_name: source.repo })

type Response = ReturnType<typeof response>
const gh = async (...responses: (Response | ((input: string | undefined) => Response))[]) => {
  const temp = await temporaryTracker()
  const calls: { args: readonly string[]; input: string | undefined }[] = []
  const make = () =>
    makeTrackerHandler((args, input) => {
      calls.push({ args, input })
      const next = responses.shift()
      const output = typeof next === "function" ? next(input) : next
      return output === undefined ? Effect.fail("Unavailable" as const) : Effect.succeed(output)
    })
  // Each operation uses a new handler, with the on-disk receipts as the sole shared state.
  return {
    ...temp,
    send: (request: TrackerRequest) => temp.send(request, make()),
    calls,
    methods: () => calls.map(({ args }) => args[5]),
  }
}

test("lists only issues, including closed ones, and advances past a PR-only page on the fixed host", async () => {
  const link = 'Link: <https://outside.invalid/?page=42>; rel="next"\r\n'
  await using t = await gh(
    response(200, [pr], link),
    response(200, [pr, { ...issue, state: "closed", body: null }]),
  )
  expect(await t.send(read)).toEqual({ _tag: "Page", tickets: [], nextCursor: "2" })
  const result = page(await t.send({ ...read, cursor: "2" }))
  expect(result.nextCursor).toBeNull()
  expect(result.tickets).toHaveLength(1)
  expect(result.tickets[0]).toMatchObject({
    id: "12",
    state: "closed",
    body: "",
    url: issue.html_url,
  })
  expect(t.calls[1]?.args).toEqual([
    "api",
    "--hostname",
    "github.com",
    "--include",
    "--method",
    "GET",
    "repos/owner/notes/issues?state=all&sort=created&direction=asc&per_page=50&page=2",
  ])
})

test("only a next relation advances the page, including empty pages", async () => {
  await using t = await gh(
    response(200, [], 'Link: <elsewhere>; x-rel="next"\r\n'),
    response(200, [], 'Link: <here>; rel="prev", <elsewhere>; rel=next\r\n'),
  )
  expect(page(await t.send(read)).nextCursor).toBeNull()
  expect(page(await t.send(read)).nextCursor).toBe("2")
})

test.each([
  { items: [issue, { ...issue, title: "Duplicate" }] },
  { items: [{ ...issue, updated_at: "unknown" }] },
  { items: [{ ...issue, body: "\uD800" }] },
  { items: [{ ...issue, title: "\uDFFF" }] },
  { items: [{ ...issue, pull_request: null }] },
  { items: [{ ...issue, html_url: issue.html_url.replace("https", "HTTPS") }] },
  { items: Array.from({ length: 51 }, () => pr) },
])("malformed issue page #%# cannot be mistaken for an empty or valid list", async ({ items }) => {
  await using t = await gh(response(200, items))
  expect(await t.send(read)).toEqual(corrupt)
})

test("repository, cursor and issue number cannot expand the CLI path or options", async () => {
  await using t = await gh()
  expect(await t.send({ ...read, source: { ...source, repo: "owner/../issues" } })).toEqual(invalid)
  expect(await t.send({ ...read, cursor: "1&per_page=3000" })).toEqual(invalid)
  expect(
    await t.send({
      ...target,
      source,
      ...content,
      _tag: "Update",
      state: "open",
      id: "1?x",
      version: "abc",
    }),
  ).toEqual(invalid)
  expect(t.calls).toHaveLength(0)
})

test("one POST per project and request, no content in argument list or local receipts", async () => {
  await using t = await gh(
    repo,
    response(201, issue),
    response(200, issue),
    repo,
    response(201, issue),
  )
  const first = saved(await t.send(add))
  expect(first).toMatchObject({ ...content, id: "12", state: "open" })
  expect(t.calls[1]?.input).toBe(JSON.stringify(content))
  expect(t.calls[1]?.args).toContain("--input")
  expect(t.calls[1]?.args.join(" ")).not.toContain(content.title)
  expect(saved(await t.send({ ...add, source: { ...source, repo: "owner/notes" } }))).toEqual(first)
  expect(await t.send({ ...add, title: "different" })).toEqual(conflict)
  expect(saved(await t.send({ ...add, projectId: "other" }))).toEqual(first)
  expect(t.methods()).toEqual(["GET", "POST", "GET", "GET", "POST"])
  const files = await t.files()
  expect(files).toHaveLength(2)
  const receipts = await Promise.all(files.map((file) => readFile(file, "utf8")))
  expect(receipts.join()).not.toContain(content.title)
})

test("rechecks the version including same-second edits, rejects a PR and forwards If-Match", async () => {
  const closed = { ...issue, state: "closed", body: "done" }
  await using t = await gh(
    response(200, [issue]),
    response(200, { ...issue, title: "edited" }),
    response(200, pr),
    response(200, issue, 'Etag: "123"\r\n'),
    response(200, closed),
    response(200, closed),
  )
  const [ticket] = page(await t.send(read)).tickets
  assert.ok(ticket !== undefined)
  const edit = {
    _tag: "Update",
    ...target,
    source,
    title: ticket.title,
    id: ticket.id,
    version: ticket.version,
    body: "done",
    state: "closed",
  } as const
  expect(await t.send(edit)).toEqual(conflict)
  expect(await t.send(edit)).toEqual(invalid)
  const result = saved(await t.send(edit))
  expect(result.state).toBe("closed")
  expect(result.version).not.toBe(ticket.version)
  expect(t.calls[4]?.args).toContain('If-Match: "123"')
  expect(t.calls[4]?.args).toContain("repos/owner/notes/issues/12")
  expect(t.calls[4]?.input).toBe(
    JSON.stringify({ title: issue.title, body: "done", state: "closed" }),
  )
  expect(saved(await t.send(edit))).toEqual(result)
  expect(await t.send({ ...edit, body: "replaced" })).toEqual(conflict)
  expect(t.methods()).toEqual(["GET", "GET", "GET", "GET", "PATCH", "GET"])
})

test("a no-op cannot reserve the version and block the next concurrent edit", async () => {
  await using t = await gh(
    response(200, [issue]),
    response(200, issue),
    response(200, issue),
    (input) =>
      response(200, {
        ...issue,
        state: "closed",
        title: input?.includes('"Other"') === true ? "Other" : issue.title,
      }),
  )
  const [ticket] = page(await t.send(read)).tickets
  assert.ok(ticket !== undefined)
  const edit = {
    _tag: "Update",
    ...target,
    source,
    ...content,
    id: ticket.id,
    version: ticket.version,
  } as const
  expect(saved(await t.send({ ...edit, state: "open" }))).toEqual(ticket)
  expect(await t.files()).toEqual([])
  const close = { ...edit, state: "closed" } as const
  const results = await Promise.all([t.send(close), t.send({ ...close, title: "Other" })])
  expect(results).toContainEqual(conflict)
  expect(results.filter((reply) => reply._tag === "Saved")).toHaveLength(1)
  expect(t.methods()).toEqual(["GET", "GET", "GET", "PATCH"])
})

test("replaying a PATCH cannot confirm a later edit or redirect to another issue", async () => {
  await using t = await gh(
    response(200, [issue]),
    response(200, issue),
    response(200, { ...issue, state: "closed" }),
    response(200, { ...issue, title: "Edited elsewhere" }),
  )
  const [ticket] = page(await t.send(read)).tickets
  assert.ok(ticket !== undefined)
  const edit = {
    _tag: "Update",
    ...target,
    source,
    ...content,
    id: ticket.id,
    version: ticket.version,
    state: "closed",
  } as const
  expect(saved(await t.send(edit)).state).toBe("closed")
  expect(await t.send(edit)).toEqual(conflict)
  const [file] = await t.files()
  assert.ok(file !== undefined)
  const receipt = await readFile(file, "utf8")
  await writeFile(file, receipt.replace('"id":"12"', '"id":"13"'))
  expect(await t.send(edit)).toEqual(corrupt)
  expect(t.methods()).toEqual(["GET", "GET", "PATCH", "GET"])
})

test("a server-side version conflict after preflight is surfaced without retry", async () => {
  await using t = await gh(
    response(200, [issue]),
    response(200, issue, 'Etag: "123"\r\n'),
    response(412, {}),
  )
  const [ticket] = page(await t.send(read)).tickets
  assert.ok(ticket !== undefined)
  const edit = {
    _tag: "Update",
    ...target,
    source,
    ...content,
    id: ticket.id,
    version: ticket.version,
    state: "closed",
  } as const
  expect(await t.send(edit)).toEqual(conflict)
  expect(t.methods()).toEqual(["GET", "GET", "PATCH"])
  expect(await t.files()).toEqual([])
})

test.each([
  { failed: true, stdout: "" },
  response(503, {}),
  { failed: false, stdout: "HTTP/2.0 201 Created\n\n{" },
  response(201, { ...issue, body: "not ours" }),
  response(201, { ...issue, html_url: "https://github.com/other/repo/issues/12" }),
  response(201, pr),
])("ambiguous create #%# leaves a durable block and never resends", async (lost) => {
  await using t = await gh(repo, lost, response(201, issue))
  expect(await t.send(add)).toEqual(uncertain)
  expect(await t.send(add)).toEqual(uncertain)
  expect(t.methods()).toEqual(["GET", "POST"])
})

test("a lost PATCH cannot run again, even if a different body is submitted with the same version", async () => {
  await using t = await gh(response(200, [issue]), response(200, issue), {
    failed: true,
    stdout: "",
  })
  const [ticket] = page(await t.send(read)).tickets
  assert.ok(ticket !== undefined)
  const edit = {
    _tag: "Update",
    ...target,
    source,
    ...content,
    id: ticket.id,
    version: ticket.version,
    state: "closed",
  } as const
  expect(await t.send(edit)).toEqual(uncertain)
  expect(await t.send(edit)).toEqual(uncertain)
  expect(await t.send({ ...edit, body: "new" })).toEqual(conflict)
  expect(t.methods()).toEqual(["GET", "GET", "PATCH"])
})

test("a confirmed refusal permits an explicit retry, while a damaged receipt blocks writes", async () => {
  await using t = await gh(repo, response(403, { message: "private" }), repo, response(201, issue))
  expect(await t.send(add)).toEqual(denied)
  expect(t.methods()).toEqual(["GET", "POST"])
  expect(saved(await t.send(add)).id).toBe("12")
  const [file] = await t.files()
  assert.ok(file !== undefined)
  await writeFile(file, "broken")
  expect(await t.send(add)).toEqual(corrupt)
  expect(t.methods()).toEqual(["GET", "POST", "GET", "POST"])
})

test("a renamed repository or an unauthenticated CLI gets no ticket content or pending receipt", async () => {
  await using t = await gh(response(200, { full_name: "other/notes" }), {
    failed: true,
    stdout: "",
  })
  expect(await t.send(add)).toEqual(conflict)
  expect(await t.send(add)).toEqual({ _tag: "Error", code: "Unavailable" })
  expect(t.methods()).toEqual(["GET", "GET"])
  expect(t.calls.every(({ input }) => input === undefined)).toBe(true)
  expect(await t.files()).toEqual([])
})

test("unavailable CLI and malformed responses return typed failures without local substitution", async () => {
  await using t = await gh(
    response(401, {}),
    response(200, [{ ...issue, title: "" }]),
    response(200, [{ ...issue, html_url: "https://outside.invalid" }]),
  )
  expect(await t.send(read)).toEqual(denied)
  expect(await t.send(read)).toEqual(corrupt)
  expect(await t.send(read)).toEqual(corrupt)
  expect(await t.send(read)).toEqual({ _tag: "Error", code: "Unavailable" })
  expect(await t.send(add)).toEqual({ _tag: "Error", code: "Unavailable" })
  expect(await t.files()).toEqual([])
})
