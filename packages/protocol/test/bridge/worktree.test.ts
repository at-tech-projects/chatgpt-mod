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

test("ticket bases and integration accept only full revisions without agent or path", () => {
  const decode = Schema.decodeUnknownOption(WorktreeRequest, strict)
  const revision = "a".repeat(40)
  expect(Option.isSome(decode({ ...acquire, bases: [revision, "b".repeat(64)] }))).toBe(true)
  for (const bases of [[], ["abc"], ["A".repeat(40)], Array.from({ length: 17 }, () => revision)])
    expect(Option.isNone(decode({ ...acquire, bases }))).toBe(true)
  const { agentId: _, ...scope } = target
  const integrate = { ...scope, _tag: "Integrate", revision }
  expect(Option.isSome(decode(integrate))).toBe(true)
  for (const patch of [
    { agentId: "a" },
    { revision: "HEAD" },
    { branch: "main" },
    { bases: [revision] },
  ])
    expect(Option.isNone(decode({ ...integrate, ...patch }))).toBe(true)
  expect(Option.isNone(decode({ ...target, _tag: "Check", bases: [revision] }))).toBe(true)
  const reply = Schema.decodeUnknownOption(WorktreeReply, strict)
  expect(Option.isSome(reply({ _tag: "Integrated", branch: "main", head: revision }))).toBe(true)
  expect(Option.isNone(reply({ _tag: "Integrated", branch: "main", head: "abc" }))).toBe(true)
  expect(
    Option.isNone(reply({ _tag: "Integrated", branch: "main", head: revision, cwd: "C:/x" })),
  ).toBe(true)
})

test("shelving targets one lease and replies with bounded saved changes", () => {
  const decode = Schema.decodeUnknownOption(WorktreeRequest, strict)
  expect(Option.isSome(decode({ ...target, _tag: "Shelve" }))).toBe(true)
  for (const patch of [{ paths: ["a"] }, { ref: "refs/x" }, { agentId: undefined }])
    expect(Option.isNone(decode({ ...target, _tag: "Shelve", ...patch }))).toBe(true)
  const reply = Schema.decodeUnknownOption(WorktreeReply, strict)
  const saved = {
    revision: "a".repeat(40),
    base: "b".repeat(40),
    ref: "refs/codex-mod/saved/x/y",
    paths: ["src/a.js"],
    total: 1,
  }
  expect(Option.isSome(reply({ _tag: "Shelved", saved: null }))).toBe(true)
  expect(Option.isSome(reply({ _tag: "Shelved", saved }))).toBe(true)
  for (const patch of [
    { total: 0 },
    { base: "HEAD" },
    { paths: Array.from({ length: 65 }, (_, i) => "f" + String(i)) },
    { cwd: "C:/x" },
  ])
    expect(Option.isNone(reply({ _tag: "Shelved", saved: { ...saved, ...patch } }))).toBe(true)
})

test("restoring and reading saves use bounded revisions and replies", () => {
  const decode = Schema.decodeUnknownOption(WorktreeRequest, strict)
  const revision = "a".repeat(40)
  const { agentId: _, key: __, ...scope } = target
  expect(Option.isSome(decode({ ...acquire, restore: revision }))).toBe(true)
  expect(Option.isNone(decode({ ...acquire, restore: "HEAD" }))).toBe(true)
  expect(Option.isSome(decode({ ...scope, _tag: "Capabilities" }))).toBe(true)
  expect(Option.isNone(decode({ ...scope, _tag: "Capabilities", key: "k" }))).toBe(true)
  for (const _tag of ["Checkpoint", "ParkIgnored"])
    expect(Option.isSome(decode({ ...target, _tag }))).toBe(true)
  for (const _tag of ["InspectSaved", "DropSaved"]) {
    expect(Option.isSome(decode({ ...scope, _tag, key: "k", revision }))).toBe(true)
    expect(Option.isNone(decode({ ...scope, _tag, key: "k", revision: "main" }))).toBe(true)
  }
  expect(Option.isSome(decode({ ...scope, _tag: "ListSaved", key: "k" }))).toBe(true)
  const reply = Schema.decodeUnknownOption(WorktreeReply, strict)
  const restored = {
    saved: revision,
    from: "b".repeat(40),
    merged: false,
    paths: ["a.txt"],
    total: 1,
    skipped: [".env"],
    skippedTotal: 1,
  }
  const ready = { _tag: "Ready", cwd: "C:/w", branch: "b", head: revision }
  expect(Option.isSome(reply({ ...ready, restored }))).toBe(true)
  expect(Option.isNone(reply({ ...ready, restored: { ...restored, skippedTotal: -1 } }))).toBe(true)
  expect(Option.isSome(reply({ _tag: "Error", code: "Diverged" }))).toBe(true)
  expect(Option.isSome(reply({ _tag: "Capabilities", features: ["restore"] }))).toBe(true)
  expect(Option.isSome(reply({ _tag: "Dropped" }))).toBe(true)
  const file = {
    path: "a.txt",
    change: "added",
    binary: false,
    added: 1,
    removed: 0,
    restorable: true,
    atHead: "missing",
  }
  const view = {
    _tag: "SavedChanges",
    revision,
    base: "b".repeat(40),
    applies: "direct",
    files: [file],
    total: 1,
    patch: "+a\n",
    truncated: false,
  }
  expect(Option.isSome(reply(view))).toBe(true)
  expect(Option.isNone(reply({ ...view, patch: "x".repeat(262_145) }))).toBe(true)
  expect(Option.isNone(reply({ ...view, files: [{ ...file, change: "renamed" }] }))).toBe(true)
  expect(Option.isSome(reply({ _tag: "Parked", parked: null }))).toBe(true)
  const parked = {
    path: "/h/.codex/worktrees/codex-mod-ignored/x-1",
    entries: ["node_modules/"],
    total: 1,
  }
  expect(Option.isSome(reply({ _tag: "Parked", parked }))).toBe(true)
  const checkpointed = {
    _tag: "Checkpointed",
    saved: null,
    head: revision,
    skipped: [],
    skippedTotal: 0,
  }
  expect(Option.isSome(reply(checkpointed))).toBe(true)
})
