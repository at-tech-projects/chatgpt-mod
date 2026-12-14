import { expect, test } from "bun:test"

import { makeHost } from "@chatgpt-mod/runtime"
import {
  definePlugin,
  Storage,
  Trackers,
  type WorktreeAccessReply,
  type WorktreeAccessRequest,
  type WorktreeReply,
  type WorktreeRequest,
  Worktrees,
} from "@chatgpt-mod/sdk"
import { Effect, Fiber, Schema } from "effect"
import { TestClock } from "effect/testing"

import { publishProjectServices } from "../../src/projects/project-services.ts"
import { makeWorktrees } from "../../src/projects/worktrees.ts"
import { fakeBridge } from "../harness.ts"

const request = {
  _tag: "Acquire",
  plugin: "demo",
  projectId: "p",
  chatId: "c",
  agentId: "a",
  key: "ticket",
} satisfies WorktreeRequest
const ready = { _tag: "Ready", branch: "ticket", cwd: "C:/fixture", head: "abc" } as const

const access: WorktreeAccessRequest = {
  plugin: "demo",
  projectId: "p",
  chatId: "c",
  cwd: "C:\\Mes projets\\dépôt",
}

test("the access channel works independently and preserves each native decision", async () => {
  const answers: WorktreeAccessReply[] = [
    "Available",
    "Cancelled",
    "NotRepository",
    "Conflict",
    "Unavailable",
  ]
  const replies = [...answers]
  const { bridge, invoked } = fakeBridge({ access: () => replies.shift() })
  const { requestAccess, execute } = makeWorktrees({
    ...bridge,
    channels: { ...bridge.channels, worktreeAccess: "access" },
  })
  if (!requestAccess) throw new Error("Missing access channel")
  expect(await Promise.all(answers.map(() => Effect.runPromise(requestAccess(access))))).toEqual(
    answers,
  )
  expect(invoked).toEqual(answers.map(() => ({ channel: "access", payload: access })))
  expect(Effect.runSync(execute(request))).toEqual({ _tag: "Error", code: "Unavailable" })
})

test("a legacy bridge cannot prompt and invalid paths or extra fields never cross IPC", () => {
  const { bridge, invoked } = fakeBridge({ work: () => "Available", access: () => "Available" })
  const channels = { ...bridge.channels, worktree: "work" }
  expect(makeWorktrees({ ...bridge, channels }).requestAccess).toBeUndefined()
  expect(
    makeWorktrees({ ...bridge, channels: { ...channels, worktreeAccess: "" } }).requestAccess,
  ).toBeUndefined()
  const { requestAccess } = makeWorktrees({
    ...bridge,
    channels: { ...channels, worktreeAccess: "access" },
  })
  if (!requestAccess) throw new Error("Missing access channel")
  const forged = { ...access, agentId: "other" }
  for (const value of [forged, { ...access, cwd: "C:/a\u0000b" }, { ...access, cwd: "C:/repo " }]) {
    expect(Effect.runSync(requestAccess(value))).toBe("Unavailable")
  }
  expect(invoked).toEqual([])
})

test("a probe and a confirmation cannot substitute for each other, even on IPC failure", async () => {
  const replies = [{ _tag: "Available" }, ready, "Allowed", null]
  const { bridge, invoked } = fakeBridge({
    work: () => "Available",
    access: () => (replies.length > 0 ? replies.shift() : Promise.reject(new Error("offline"))),
  })
  const { execute, requestAccess } = makeWorktrees({
    ...bridge,
    channels: { ...bridge.channels, worktree: "work", worktreeAccess: "access" },
  })
  if (!requestAccess) throw new Error("Missing access channel")
  const probe = { ...request, _tag: "Available" } as const
  expect(await Effect.runPromise(execute(probe))).toEqual({ _tag: "Error", code: "Unavailable" })
  const attempts = Array.from({ length: replies.length + 1 }, () => requestAccess(access))
  expect(await Effect.runPromise(Effect.all(attempts))).toEqual(
    attempts.map(() => "Unavailable" as const),
  )
  expect(invoked).toEqual([
    { channel: "work", payload: probe },
    ...attempts.map(() => ({ channel: "access", payload: access })),
  ])
})

const setup = (reply: () => unknown) => {
  const { bridge, invoked } = fakeBridge({ work: reply })
  const service = makeWorktrees({ ...bridge, channels: { ...bridge.channels, worktree: "work" } })
  return { invoked, execute: (value: WorktreeRequest) => Effect.runPromise(service.execute(value)) }
}

test("the adapter publishes worktrees alongside storage and trackers to the same plugin", async () => {
  const { bridge, invoked } = fakeBridge({ work: () => ready })
  const current = { ...bridge, channels: { ...bridge.channels, worktree: "work" } }
  const replies: WorktreeReply[] = []
  const core = definePlugin({
    id: "core",
    config: Schema.Struct({}),
    setup: () => Effect.asVoid(publishProjectServices(current)),
  })
  const consumer = definePlugin({
    id: "demo",
    config: Schema.Struct({}),
    inject: [Storage, Trackers, Worktrees],
    setup: () =>
      Effect.gen(function* () {
        const { execute } = yield* Worktrees
        replies.push(yield* execute(request))
      }),
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const host = yield* makeHost
        yield* host.load(core, {})
        yield* host.load(consumer, {})
      }),
    ),
  )
  expect(replies).toEqual([ready])
  expect(invoked).toEqual([{ channel: "work", payload: request }])
})

test("a missing channel or undeclared input never sends a request", async () => {
  const { bridge, invoked } = fakeBridge()
  for (const candidate of [undefined, bridge]) {
    expect(makeWorktrees(candidate).requestAccess).toBeUndefined()
    expect(Effect.runSync(makeWorktrees(candidate).execute(request))).toEqual({
      _tag: "Error",
      code: "Unavailable",
    })
  }
  expect(invoked).toEqual([])
  const client = setup(() => ready)
  const forged = { ...request, root: "C:/other" }
  expect(await client.execute(forged)).toEqual({ _tag: "Error", code: "InvalidRequest" })
  expect(client.invoked).toEqual([])
})

test("all operations preserve the full target and the host's typed errors", async () => {
  const dirty = { _tag: "Error", code: "Dirty" } as const
  const released = { _tag: "Released" } as const
  const available = { _tag: "Available" } as const
  const replies = [available, ready, ready, dirty, released]
  const { execute, invoked } = setup(() => replies.shift())
  const check = { ...request, _tag: "Check" } as const
  const release = { ...request, _tag: "Release" } as const
  const probe = { ...request, _tag: "Available" } as const
  const preflight = { ...request, _tag: "Preflight" } as const
  expect(await execute(probe)).toEqual(available)
  expect(await execute(preflight)).toEqual(ready)
  expect(await execute(request)).toEqual(ready)
  expect(await execute(check)).toEqual(dirty)
  expect(await execute(release)).toEqual(released)
  expect(invoked).toEqual(
    [probe, preflight, request, check, release].map((payload) => ({ channel: "work", payload })),
  )
})

test("availability and preflight cannot substitute for one another or expose a path", async () => {
  const replies = [ready, { _tag: "Available" }, { _tag: "Available", cwd: ready.cwd }]
  const { execute } = setup(() => replies.shift())
  const unavailable = { _tag: "Error", code: "Unavailable" } as const
  expect(await execute({ ...request, _tag: "Available" })).toEqual(unavailable)
  expect(await execute({ ...request, _tag: "Preflight" })).toEqual(unavailable)
  expect(await execute({ ...request, _tag: "Available" })).toEqual(unavailable)
})

test("a success for the wrong operation cannot confirm a write", async () => {
  const replies = [{ _tag: "Released" }, ready]
  const { execute } = setup(() => replies.shift())
  const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
  expect(await execute(request)).toEqual(uncertain)
  expect(await execute({ ...request, _tag: "Release" })).toEqual(uncertain)
})

test("a commit needs the exact turn, base, fingerprint and published revision", async () => {
  const base = "a".repeat(40)
  const fingerprint = "b".repeat(64)
  const revision = "c".repeat(40)
  const input = { ...request, _tag: "Commit", turnId: "t", base, fingerprint } as const
  const commit = { turnId: "t", base, fingerprint, revision, paths: ["a.ts"] }
  const saved = { ...ready, head: revision, commit }
  const preview = { ...ready, head: base, commit: { ...commit, revision: null } }
  const invalid = (patch: Partial<typeof commit>) => ({ ...saved, commit: { ...commit, ...patch } })
  const answers = [
    ready,
    preview,
    { ...saved, head: base },
    invalid({ turnId: "other" }),
    invalid({ base: revision }),
    invalid({ fingerprint: "d".repeat(64) }),
    invalid({ paths: [] }),
  ]
  await Promise.all(
    answers.map(async (answer) => {
      const client = setup(() => answer)
      expect(await client.execute(input)).toEqual({ _tag: "Error", code: "Unconfirmed" })
      expect(client.invoked).toHaveLength(1)
    }),
  )
  const replies = [preview, saved, saved, saved]
  const { execute } = setup(() => replies.shift())
  expect(await execute({ ...request, _tag: "PreviewCommit", turnId: "t", base })).toEqual(preview)
  expect(await execute(input)).toEqual(saved)
  expect(await execute({ ...request, _tag: "CommitReceipt", turnId: "t" })).toEqual(saved)
  expect(await execute({ ...request, _tag: "Preflight" })).toEqual({
    _tag: "Error",
    code: "Unavailable",
  })
})

test.each([
  () => Promise.reject(new Error("private")),
  () => ({ ...ready, extra: "private" }),
  () => ({ _tag: "Error", code: "private" }),
])("an ambiguous IPC result (case %#) never leaks details or retries", async (reply) => {
  const { execute, invoked } = setup(reply)
  const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
  expect(await execute(request)).toEqual(uncertain)
  expect(await execute({ ...request, _tag: "Release" })).toEqual(uncertain)
  const reads = ["Check", "Preflight", "Available"] as const
  const results = await Promise.all(reads.map((_tag) => execute({ ...request, _tag })))
  expect(results).toEqual(reads.map(() => ({ _tag: "Error", code: "Unavailable" }) as const))
  expect(invoked).toHaveLength(5)
})

test("integration needs its own success and an Acquire forwards reviewed bases unchanged", async () => {
  const revision = "c".repeat(40)
  const integrated = { _tag: "Integrated", branch: "main", head: revision } as const
  const replies = [integrated, ready, { _tag: "Error", code: "Dirty" }, ready]
  const { execute, invoked } = setup(() => replies.shift())
  const { agentId: _, ...scope } = request
  const integrate = { ...scope, _tag: "Integrate", revision } as const
  const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
  expect(await execute(integrate)).toEqual(integrated)
  expect(await execute(integrate)).toEqual(uncertain)
  expect(await execute(integrate)).toEqual({ _tag: "Error", code: "Dirty" })
  const based = { ...request, bases: [revision] }
  expect(await execute(based)).toEqual(ready)
  expect(invoked.map(({ payload }) => payload)).toEqual([integrate, integrate, integrate, based])
})

test("shelving needs its own reply and an ambiguous answer stays unconfirmed", async () => {
  const shelved = { _tag: "Shelved", saved: null } as const
  const replies = [shelved, ready, { _tag: "Error", code: "Dirty" }]
  const { execute } = setup(() => replies.shift())
  const shelve = { ...request, _tag: "Shelve" } as const
  expect(await execute(shelve)).toEqual(shelved)
  expect(await execute(shelve)).toEqual({ _tag: "Error", code: "Unconfirmed" })
  expect(await execute(shelve)).toEqual({ _tag: "Error", code: "Dirty" })
})

test("saving waits two minutes before an uncertain answer, short operations thirty seconds", async () => {
  const { bridge } = fakeBridge({ work: () => new Promise<never>(() => {}) })
  const service = makeWorktrees({ ...bridge, channels: { ...bridge.channels, worktree: "work" } })
  const outcomes: Record<string, WorktreeReply> = {}
  const track = (name: string, input: WorktreeRequest) =>
    Effect.forkChild(
      service.execute(input).pipe(
        Effect.tap((reply) =>
          Effect.sync(() => {
            outcomes[name] = reply
          }),
        ),
      ),
    )
  await Effect.runPromise(
    Effect.gen(function* () {
      const shelve = yield* track("shelve", { ...request, _tag: "Shelve" })
      const check = yield* track("check", { ...request, _tag: "Check" })
      yield* TestClock.adjust("31 seconds")
      yield* Fiber.join(check)
      expect(outcomes).toEqual({ check: { _tag: "Error", code: "Unavailable" } })
      yield* TestClock.adjust("90 seconds")
      yield* Fiber.join(shelve)
      expect(outcomes["shelve"]).toEqual({ _tag: "Error", code: "Unconfirmed" })
    }).pipe(Effect.provide(TestClock.layer())),
  )
})

test("a restore needs the exact save in its reply and waits two minutes", async () => {
  const revision = "c".repeat(40)
  const restored = {
    saved: revision,
    from: "d".repeat(40),
    merged: false,
    paths: ["a.txt"],
    total: 1,
    skipped: [],
    skippedTotal: 0,
  }
  const replies = [
    { ...ready, head: revision, restored },
    { ...ready, head: revision },
    { ...ready, head: revision, restored: { ...restored, saved: "e".repeat(40) } },
    { ...ready, restored },
  ]
  const { execute } = setup(() => replies.shift())
  const restore = { ...request, restore: revision }
  const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
  expect(await execute(restore)).toEqual({ ...ready, head: revision, restored })
  expect(await execute(restore)).toEqual(uncertain)
  expect(await execute(restore)).toEqual(uncertain)
  expect(await execute(request)).toEqual(uncertain)
})

test("new reads stay repeatable and new writes stay unconfirmed on an ambiguous reply", async () => {
  const { execute } = setup(() => ({ _tag: "Released" }))
  const { agentId: _, ...keyed } = request
  const { key: __, ...scope } = keyed
  const revision = "c".repeat(40)
  const unavailable = { _tag: "Error", code: "Unavailable" } as const
  const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
  expect(await execute({ ...scope, _tag: "Capabilities" })).toEqual(unavailable)
  expect(await execute({ ...keyed, _tag: "ListSaved" })).toEqual(unavailable)
  expect(await execute({ ...keyed, _tag: "InspectSaved", revision })).toEqual(unavailable)
  expect(await execute({ ...keyed, _tag: "DropSaved", revision })).toEqual(uncertain)
  expect(await execute({ ...request, _tag: "Checkpoint" })).toEqual(uncertain)
  expect(await execute({ ...request, _tag: "ParkIgnored" })).toEqual(uncertain)
  const answers = setup(() => ({ _tag: "Dropped" }))
  expect(await answers.execute({ ...keyed, _tag: "DropSaved", revision })).toEqual({
    _tag: "Dropped",
  })
})
