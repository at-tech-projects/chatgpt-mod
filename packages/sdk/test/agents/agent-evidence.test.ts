import { expect, test } from "bun:test"

import {
  type AgentJob,
  openAgentEvidence,
  PluginContext,
  SessionError,
  Sessions,
  type SessionTurn,
  Storage,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { scope, turn } from "../fixtures/agent-fixture.ts"

const job: AgentJob = {
  id: "run/step/1",
  parentId: scope.chatId,
  agentId: "child",
  turnId: turn.id,
  status: "completed",
}
const other = { ...job, id: "run/step/2", agentId: "other" }
const message = { kind: "agent-message", id: "answer", text: "Report" } as const
const command = {
  kind: "command",
  id: "execution",
  command: "run checks",
  status: "completed",
  exitCode: 0,
  output: null,
} as const
const completed: SessionTurn = { ...turn, status: "completed", items: [command, message] }
const unavailable = new SessionError({ reason: "unavailable", message: "history offline" })

const fixture = (storage = fakeStorage()) => {
  const calls: string[] = []
  const history: { current: SessionTurn | null; onRead?: Effect.Effect<void> } = {
    current: completed,
  }
  const { service, emit } = makeTestSessions({
    listTurns: (id, options) =>
      Effect.gen(function* () {
        calls.push(id)
        yield* history.onRead ?? Effect.void
        expect(options?.itemsView).toBe("full")
        if (!history.current) return yield* unavailable
        return {
          data: [{ ...completed, id: "unrelated" }, history.current],
          nextCursor: null,
          backwardsCursor: null,
        }
      }),
    archive: (id) =>
      Effect.sync(() => {
        calls.push("archive/" + id)
      }),
  })
  const open = (target = scope, plugin = "demo") =>
    openAgentEvidence(target).pipe(
      Effect.provideService(Storage, storage),
      Effect.provideService(Sessions, service),
      Effect.provideService(PluginContext, {
        id: plugin,
        name: "Demo",
        publish: () => Effect.void,
      }),
    )
  return { calls, history, emit, open }
}

const readOffline = async (storage: Storage["Service"], ...jobs: AgentJob[]) => {
  const back = fixture(storage)
  back.history.current = null
  const results = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const reader = yield* back.open()
        return yield* Effect.forEach(jobs, (task) => reader.result(task))
      }),
    ),
  )
  expect(back.calls).toEqual([])
  return results
}

test("only message and command evidence survives, including with a small storage quota", async () => {
  const storage = fakeStorage({ quotaBytes: 1024 })
  const f = fixture(storage)
  const large = "not evidence".repeat(1000)
  const observed: SessionTurn = {
    ...completed,
    rootTurnId: "root",
    durationMs: 42,
    items: [
      { kind: "user-message", id: "input", text: large },
      { kind: "reasoning", id: "internal", summary: large },
      { kind: "file-change", id: "edit", files: [large], status: "completed" },
      { ...command, output: large },
      message,
    ],
  }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        expect(yield* evidence.result(job, observed)).toEqual(completed)
        expect(f.calls).toEqual([])
        expect(yield* evidence.result(job, { ...observed, itemsView: "summary" })).toEqual(
          completed,
        )
        expect(f.calls).toEqual(["child"])
        f.emit({ kind: "deleted", threadId: job.agentId })
      }),
    ),
  )
  expect(await readOffline(storage, job)).toEqual([completed])
})

test("a legacy snapshot stays identical when a later adapter also proves the logical input", async () => {
  const storage = fakeStorage()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* fixture(storage).open()
        yield* evidence.result(job, completed)
      }),
    ),
  )
  const reopened = fixture(storage)
  const enriched = { ...command, logicalCommand: "checks" }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* reopened.open()
        reopened.history.current = { ...completed, items: [enriched, message] }
        expect(yield* evidence.result(job)).toEqual(completed)
        for (const changed of [
          { ...enriched, command: "different" },
          { ...enriched, id: "another" },
          { ...enriched, exitCode: 1 },
          { ...enriched, status: "failed" },
        ]) {
          reopened.history.current = { ...completed, items: [changed, message] }
          expect(yield* Effect.flip(evidence.result(job))).toMatchObject({ reason: "Unconfirmed" })
        }
        yield* evidence.retire(job)
        expect(yield* evidence.result(job)).toEqual(completed)
      }),
    ),
  )
})

test("logical input survives retirement, stays tied to the exact job and is itself verified", async () => {
  const storage = fakeStorage()
  const f = fixture(storage)
  const recorded = { ...command, logicalCommand: "checks" }
  const snapshot = { ...completed, items: [recorded, message] }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        const observed = {
          ...completed,
          items: [{ ...recorded, output: "transient log" }, message],
        }
        expect(yield* evidence.result(job, observed)).toEqual(snapshot)
        for (const changed of [
          command,
          { ...recorded, logicalCommand: "other" },
          { ...recorded, command: "other" },
        ]) {
          f.history.current = { ...completed, items: [changed, message] }
          expect(yield* Effect.flip(evidence.result(job))).toMatchObject({ reason: "Unconfirmed" })
        }
        f.history.current = snapshot
        expect(yield* evidence.result(job)).toEqual(snapshot)
        yield* evidence.retire(job)
      }),
    ),
  )
  const reopened = fixture(storage)
  reopened.history.current = null
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* reopened.open()
        expect(yield* evidence.result(job)).toEqual(snapshot)
        expect(reopened.calls).toEqual([])
        yield* Effect.flip(evidence.result({ ...job, turnId: "another-turn" }))
        yield* Effect.flip(evidence.result({ ...job, agentId: "another-agent" }))
        expect(yield* Effect.flip(evidence.result({ ...job, id: "run/step/2" }))).toEqual(
          unavailable,
        )
      }),
    ),
  )
})

test("live rereads reject altered messages, commands or missing turns without replacing the proof", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        yield* evidence.result(job)
        for (const altered of [
          { ...completed, items: [command, { ...message, text: "new" }] },
          { ...completed, items: [{ ...command, exitCode: 1 }, message] },
          { ...completed, items: [{ ...command, status: "failed" }, message] },
          { ...completed, items: [{ ...command, command: "different" }, message] },
          { ...completed, items: [message] },
          { ...completed, id: "other" },
        ]) {
          f.history.current = altered
          expect(yield* Effect.flip(evidence.result(job))).toMatchObject({ reason: "Unconfirmed" })
        }
        f.history.current = {
          ...completed,
          items: [{ ...command, output: "extra output" }, message],
        }
        expect(yield* evidence.result(job)).toEqual(completed)
        expect(f.calls).toHaveLength(8)
      }),
    ),
  )
})

test("closed, archived, reverted, parent or unrelated deletions never mask an unavailable server", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        yield* evidence.result(job)
        yield* evidence.result(other)
        f.history.current = null
        for (const kind of ["closed", "archived", "reverted"] as const)
          f.emit({ kind, threadId: job.agentId })
        f.emit({ kind: "deleted", threadId: scope.chatId })
        f.emit({ kind: "deleted", threadId: "foreign" })
        expect(yield* Effect.flip(evidence.result(job))).toEqual(unavailable)
        f.emit({ kind: "deleted", threadId: job.agentId })
        f.emit({ kind: "deleted", threadId: job.agentId })
        expect(yield* evidence.result(job)).toEqual(completed)
        expect(yield* Effect.flip(evidence.result(other))).toEqual(unavailable)
        expect(f.calls).toEqual(["child", "other", "child", "other"])
      }),
    ),
  )
})

test("only a matching deletion during an in-flight read can release its recorded proof", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        yield* evidence.result(job, completed)
        f.history.current = null
        f.history.onRead = Effect.sync(() => {
          f.emit({ kind: "deleted", threadId: other.agentId })
        })
        expect(yield* Effect.flip(evidence.result(job))).toEqual(unavailable)
        f.history.onRead = Effect.sync(() => {
          f.emit({ kind: "deleted", threadId: job.agentId })
        })
        expect(yield* evidence.result(job)).toEqual(completed)
        expect(yield* evidence.result(job)).toEqual(completed)
        expect(f.calls).toEqual(["child", "child"])
      }),
    ),
  )
})

test("deletion after reopening retires every recorded turn of that child even without a subsequent read", async () => {
  const storage = fakeStorage()
  const f = fixture(storage)
  const second = { ...job, id: "next", turnId: "turn-2" }
  const next = { ...completed, id: second.turnId }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        yield* evidence.result(job)
        yield* evidence.result(second, next)
      }),
    ),
  )
  f.emit({ kind: "deleted", threadId: job.agentId })
  const watcher = fixture(storage)
  watcher.history.current = null
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* watcher.open()
        expect(yield* Effect.flip(evidence.result(job))).toEqual(unavailable)
        watcher.emit({ kind: "deleted", threadId: job.agentId })
        yield* Effect.yieldNow
        yield* Effect.yieldNow
      }),
    ),
  )
  expect(await readOffline(storage, job, second)).toEqual([completed, next])
})

test("retire is explicit, durable, per job and never archives a thread or loads its history", async () => {
  const storage = fakeStorage()
  const f = fixture(storage)
  const sibling = { ...job, id: "next", turnId: "turn-2" }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        expect(yield* Effect.flip(evidence.retire(job))).toMatchObject({ reason: "Unconfirmed" })
        yield* evidence.result(job, completed)
        yield* evidence.result(sibling, { ...completed, id: sibling.turnId })
        f.history.current = null
        yield* evidence.retire(job)
        yield* evidence.retire(job)
        expect(f.calls).toEqual([])
      }),
    ),
  )
  const back = fixture(storage)
  back.history.current = null
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* back.open()
        expect(yield* evidence.result(job)).toEqual(completed)
        expect(back.calls).toEqual([])
        expect(yield* Effect.flip(evidence.result(sibling))).toEqual(unavailable)
      }),
    ),
  )
})

test("identity and completion are required for both live and retired proofs", async () => {
  const f = fixture()
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        yield* evidence.result(job, completed)
        for (const mismatch of [
          { ...job, parentId: "elsewhere" },
          { ...job, agentId: scope.chatId },
          { ...job, agentId: "different" },
          { ...job, turnId: "different" },
          { ...job, turnId: null },
          { ...job, status: "failed" as const },
        ]) {
          expect((yield* Effect.flip(evidence.result(mismatch)))._tag).toBe("AgentJobError")
          expect((yield* Effect.flip(evidence.retire(mismatch)))._tag).toBe("AgentJobError")
        }
        yield* evidence.retire(job)
        yield* Effect.flip(evidence.result({ ...job, agentId: "different" }))
        expect(f.calls).toEqual([])
        f.history.current = null
        const another = yield* f.open({ ...scope, projectId: "elsewhere" })
        const plugin = yield* f.open(scope, "different")
        expect(yield* Effect.flip(another.result(job))).toEqual(unavailable)
        expect(yield* Effect.flip(plugin.result(job))).toEqual(unavailable)
      }),
    ),
  )
})

test("a second window can archive a sibling during a long history read without losing either proof", async () => {
  const storage = fakeStorage()
  const f = fixture(storage)
  const long = { ...completed, items: [{ ...message, text: "é💡".repeat(32_000) }, command] }
  f.history.current = long
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const reader = yield* f.open()
        const writer = yield* fixture(storage).open()
        f.history.onRead = writer
          .result(other, completed)
          .pipe(Effect.andThen(writer.retire(other)), Effect.orDie)
        expect(yield* reader.result(job)).toEqual(long)
        expect(f.calls).toEqual(["child"])
        yield* reader.retire(job)
        const competing = { ...other, id: "race" }
        f.history.onRead = writer.result(competing, completed).pipe(Effect.asVoid, Effect.orDie)
        expect(yield* Effect.flip(reader.result(competing))).toMatchObject({
          reason: "Unconfirmed",
        })
        yield* writer.retire(competing)
        expect(yield* reader.result(competing)).toEqual(completed)
      }),
    ),
  )
  expect(await readOffline(storage, job, other)).toEqual([long, completed])
})

test("a failed write is reported and cannot produce independent evidence", async () => {
  const f = fixture(fakeStorage({ quotaBytes: 1 }))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const evidence = yield* f.open()
        expect(yield* Effect.flip(evidence.result(job))).toMatchObject({ code: "QuotaExceeded" })
        f.emit({ kind: "deleted", threadId: job.agentId })
        f.history.current = null
        expect(yield* Effect.flip(evidence.result(job))).toEqual(unavailable)
        yield* Effect.flip(evidence.retire(job))
      }),
    ),
  )
})
