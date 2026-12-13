import { expect, test } from "bun:test"

import { STORAGE_QUOTA_BYTES, StorageReply, StorageRequest } from "@chatgpt-mod/protocol"
import { Schema } from "effect"

const target = { plugin: "notes", projectId: "host/project", chatId: "a" }
const write = {
  ...target,
  _tag: "CompareAndSet",
  key: "history",
  version: 1,
  expectedRevision: 0,
  json: "true",
}

test("storage has explicit scopes and safe counters, even for an initial write", () => {
  const valid = Schema.is(StorageRequest)
  expect(valid(write)).toBe(true)
  expect(valid({ ...write, chatId: null })).toBe(true)
  for (const patch of [
    { plugin: "../other" },
    { projectId: " " },
    { chatId: undefined },
    { chatId: "" },
    { key: "x".repeat(513) },
    { version: 0 },
    { fromVersion: -1 },
    { expectedRevision: 0.1 },
    { expectedRevision: -1 },
    { expectedRevision: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    expect(valid({ ...write, ...patch })).toBe(false)
  }
  expect(valid({ ...target, _tag: "List", after: null, limit: 101 })).toBe(false)
})

test("usage keeps the caller's scope and reports only consistent byte counts", () => {
  expect(STORAGE_QUOTA_BYTES).toBe(4_194_304)
  const request = { ...target, _tag: "Usage" }
  expect(Schema.is(StorageRequest)(request)).toBe(true)
  expect(Schema.is(StorageRequest)({ ...request, projectId: "" })).toBe(false)
  const valid = Schema.is(StorageReply)
  const reply = { _tag: "Usage", usedBytes: 0, quotaBytes: STORAGE_QUOTA_BYTES }
  expect(valid(reply)).toBe(true)
  expect(valid({ ...reply, usedBytes: STORAGE_QUOTA_BYTES })).toBe(true)
  for (const usedBytes of [-1, 0.5, STORAGE_QUOTA_BYTES + 1])
    expect(valid({ ...reply, usedBytes })).toBe(false)
  expect(valid({ ...reply, quotaBytes: Number.MAX_SAFE_INTEGER + 1 })).toBe(false)
})

test("replies distinguish a missing document, a commit and an error", () => {
  const valid = Schema.is(StorageReply)
  expect(valid({ _tag: "Read", entry: null })).toBe(true)
  expect(valid({ _tag: "Written", revision: 1 })).toBe(true)
  expect(valid({ _tag: "Written", revision: 0 })).toBe(false)
  expect(valid({ _tag: "Error", code: "Conflict" })).toBe(true)
  expect(valid({ _tag: "Error", code: "unknown" })).toBe(false)
})
