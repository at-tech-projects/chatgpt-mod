import { expect, test } from "bun:test"

import {
  ModConfig,
  WorktreeAccessRequest,
  WorktreeAccessReply,
  WorktreeReply,
  WorktreeRequest,
} from "@chatgpt-mod/protocol"
import { Option, Schema } from "effect"

const target = {
  plugin: "demo",
  projectId: "project id",
  chatId: "c",
  agentId: "a",
  key: "ticket-1",
}
const acquire = { ...target, _tag: "Acquire" } satisfies WorktreeRequest
const strict = { onExcessProperty: "error" } as const

test("worktree commands have bounded identities and accept no renderer-supplied path or branch", () => {
  const decode = Schema.decodeUnknownOption(WorktreeRequest, strict)
  for (const _tag of ["Acquire", "Check", "Release", "Preflight", "Available"]) {
    expect(Option.isSome(decode({ ...target, _tag }))).toBe(true)
    expect(Option.isNone(decode({ ...target, _tag, key: "" }))).toBe(true)
    expect(Option.isNone(decode({ ...target, _tag, root: "C:/other" }))).toBe(true)
  }
  for (const name of ["projectId", "chatId", "agentId", "key"]) {
    for (const invalid of ["", " ", "p ", "line\nfeed", "x".repeat(513)]) {
      expect(Option.isNone(decode({ ...acquire, [name]: invalid }))).toBe(true)
    }
  }
  for (const patch of [
    { _tag: "Delete" },
    { plugin: "../demo" },
    { plugin: "a".repeat(121) },
    { key: undefined },
    { root: "C:/other" },
    { cwd: "C:/other" },
    { branch: "main" },
  ]) {
    expect(Option.isNone(decode({ ...acquire, ...patch }))).toBe(true)
  }
})

test("worktree replies are closed and project authorization is optional", () => {
  const decode = Schema.decodeUnknownOption(WorktreeReply, strict)
  const ready = { _tag: "Ready", cwd: "C:/temporary", branch: "branch", head: "abc" }
  expect(Option.isSome(decode(ready))).toBe(true)
  expect(Option.isSome(decode({ _tag: "Released" }))).toBe(true)
  expect(Option.isSome(decode({ _tag: "Available" }))).toBe(true)
  expect(Option.isNone(decode({ _tag: "Available", cwd: ready.cwd }))).toBe(true)
  expect(Option.isSome(decode({ _tag: "Error", code: "Dirty" }))).toBe(true)
  expect(Option.isNone(decode({ ...ready, head: "" }))).toBe(true)
  expect(Option.isNone(decode({ ...ready, extra: true }))).toBe(true)
  expect(Option.isNone(decode({ _tag: "Error", code: "unknown" }))).toBe(true)
  const config = Schema.decodeUnknownSync(ModConfig)
  expect(config({})).toEqual({ plugins: {} })
  const worktreeProjects = { p: "C:/fixture" }
  expect(config({ worktreeProjects }).worktreeProjects).toEqual(worktreeProjects)
  expect(Schema.is(ModConfig)({ plugins: {}, worktreeProjects: { p: 2 } })).toBe(false)
})

test("only the confirmation contract can carry a candidate directory", () => {
  const request = { plugin: "demo", projectId: "p", chatId: "c", cwd: "C:/repo" }
  const decode = Schema.decodeUnknownOption(WorktreeAccessRequest, strict)
  expect(Option.isSome(decode(request))).toBe(true)
  for (const extra of [
    { cwd: "" },
    { cwd: "x".repeat(32_768) },
    { cwd: "C:/foo\nbar" },
    { agentId: "worker" },
    { approved: true },
  ]) {
    expect(Option.isNone(decode({ ...request, ...extra }))).toBe(true)
  }
  expect(Schema.is(WorktreeAccessReply)("Available")).toBe(true)
  expect(Schema.is(WorktreeAccessReply)({ approved: true })).toBe(false)
})
