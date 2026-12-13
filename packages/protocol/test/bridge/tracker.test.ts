import { expect, test } from "bun:test"

import { TrackerReply, TrackerRequest, TrackerSource, TrackerTicket } from "@chatgpt-mod/protocol"
import { Option, Schema } from "effect"

const source = { kind: "github", repo: "a-b/project.docs" } as const
const target = { plugin: "demo", projectId: "C:\\Projects\\Example Project", source }
const content = { title: "Fix login", body: "First line\nSecond line" }
const create = { ...target, _tag: "Create", ...content, requestId: "r1" } satisfies TrackerRequest
const ticket = { id: "1", ...content, state: "open", version: "v1" } satisfies TrackerTicket

test("the tracker contract requires bounded explicit targets, cursors and revisions", () => {
  const decode = Schema.decodeUnknownOption(TrackerRequest, { onExcessProperty: "error" })
  expect(Option.isSome(decode(create))).toBe(true)
  const list = { ...target, _tag: "List", cursor: null }
  const update = { ...target, _tag: "Update", ...ticket }
  expect(Option.isSome(decode(list))).toBe(true)
  expect(Option.isSome(decode(update))).toBe(true)
  for (const bad of [
    { ...list, plugin: "../demo" },
    { ...list, plugin: "a".repeat(121) },
    { ...list, projectId: "" },
    { ...list, projectId: " " },
    { ...list, projectId: "p " },
    { ...list, projectId: "p\nq" },
    { ...list, cursor: "c".repeat(513) },
    { ...list, cursor: undefined },
    { ...list, source: { ...source, extra: true } },
    { ...create, extra: true },
    { ...create, title: "  " },
    { ...create, title: "first\nsecond" },
    { ...create, title: "t".repeat(257) },
    { ...create, requestId: "" },
    { ...create, body: "\0" },
    { ...create, body: "b".repeat(65_537) },
    { ...update, version: "" },
    { ...update, state: "unknown" },
    { ...update, id: "x\n" },
    { ...update, url: "https://github.com/a-b/project.docs/issues/1" },
  ]) {
    expect(Option.isNone(decode(bad))).toBe(true)
  }
})

test("GitHub accepts a repository name only, never a URL, query or path", () => {
  const valid = Schema.is(TrackerSource)
  expect(valid({ kind: "sqlite" })).toBe(true)
  expect(valid({ kind: "markdown" })).toBe(true)
  expect(valid(source)).toBe(true)
  for (const repo of [
    "",
    "a",
    "a/..",
    "-a/b",
    "a/b/c",
    "a/b?x",
    "https://github.com/a/b",
    "a/b#x",
  ]) {
    expect(valid({ ...source, repo })).toBe(false)
  }
})

test("reply bounds and error codes are closed over the declared protocol", () => {
  const valid = Schema.is(TrackerReply)
  expect(valid({ _tag: "Error", code: "Unconfirmed" })).toBe(true)
  expect(valid({ _tag: "Error", code: "unexpected" })).toBe(false)
  const page = { _tag: "Page", tickets: [ticket], nextCursor: null }
  expect(valid(page)).toBe(true)
  expect(valid({ ...page, tickets: Array.from({ length: 101 }, () => ticket) })).toBe(false)
  expect(valid({ _tag: "Saved", ticket })).toBe(true)
  const withUrl = (url: string) => Schema.is(TrackerTicket)({ ...ticket, url })
  expect(withUrl("https://github.com/a-b/project.docs/issues/1")).toBe(true)
  expect(withUrl("https://user@github.com/a-b/project.docs/issues/1")).toBe(false)
  expect(withUrl("javascript:void(0)")).toBe(false)
})
