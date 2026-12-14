import { expect, test } from "bun:test"

import type { ChatItem } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { development, review, specification } from "../turns.ts"
import { fixture, ticket } from "./fixture.ts"

const one = ticket("1")
const revision = "abc1234"
const execution = {
  kind: "command",
  id: "cmd",
  command: "runner -- bun test",
  logicalCommand: "bun test",
  status: "completed",
  exitCode: 0,
  output: null,
} as const
const report = (command: string, version = revision, exitCode = 0): ChatItem => ({
  kind: "agent-message",
  id: "report",
  text: JSON.stringify({ revision: version, command, exitCode, evidence: "case 12" }),
})

const testing = async () => {
  const f = fixture()
  const batch = await Effect.runPromise(f.open())
  await Effect.runPromise(batch.start([one]))
  f.finish(specification("spec"))
  await Effect.runPromise(batch.reconcile)
  await Effect.runPromise(batch.read)
  await Effect.runPromise(batch.act(one, "reviewed"))
  f.options.head = revision
  f.finish(development(revision))
  await Effect.runPromise(batch.reconcile)
  return { f, batch }
}

test.each([execution.command, execution.logicalCommand])(
  "the exact recorded command %s survives restart and review",
  async (command) => {
    const { f, batch } = await testing()
    f.finish("", { items: [execution, report(command)] })
    await Effect.runPromise(batch.reconcile)
    expect(f.calls).toHaveLength(4)
    const reopened = await Effect.runPromise(f.open())
    f.finish(review(revision, true))
    await Effect.runPromise(reopened.reconcile)
    expect((await Effect.runPromise(reopened.read))[0]?.state).toBe("done")
  },
)

const rejected: [string, ChatItem[]][] = [
  ["substring", [execution, report("test")]],
  ["extra space", [execution, report("bun  test")]],
  ["different case", [execution, report("BUN TEST")]],
  ["failed status", [{ ...execution, status: "failed" }, report("bun test")]],
  ["missing exit code", [{ ...execution, exitCode: null }, report("bun test")]],
  ["wrong exit code", [{ ...execution, exitCode: 1 }, report("bun test")]],
  [
    "unconfirmed failure",
    [{ ...execution, status: "interrupted", exitCode: 1 }, report("bun test", revision, 1)],
  ],
  [
    "later interruption",
    [execution, { ...execution, id: "last", status: "interrupted" }, report("bun test")],
  ],
  ["different revision", [execution, report("bun test", "bad1234")]],
]

test.each(rejected)("a report cannot advance the batch with %s", async (_, items) => {
  const { f, batch } = await testing()
  f.finish("", { items })
  await Effect.runPromise(batch.reconcile)
  expect((await Effect.runPromise(batch.read))[0]?.state).toBe("blocked")
  expect(f.calls).toHaveLength(3)
})

test("a previous attempt's logical command cannot certify the corrected revision", async () => {
  const { f, batch } = await testing()
  const failed = { ...execution, id: "last", status: "failed", exitCode: 1 }
  f.finish("", { items: [execution, failed, report("bun test", revision, 1)] })
  await Effect.runPromise(batch.reconcile)
  expect(f.calls.at(-1)?.text).toContain("case 12")
  f.options.head = "def5678"
  f.finish(development(f.options.head))
  await Effect.runPromise(batch.reconcile)
  f.finish("", { items: [report("bun test", f.options.head)] })
  await Effect.runPromise(batch.reconcile)
  const result = (await Effect.runPromise(batch.read))[0]
  expect(result?.state).toBe("blocked")
  expect(result?.steps[2]?.attempt).toBe(2)
  expect(result?.detail).toContain("Commande réussie introuvable")
  expect(f.calls).toHaveLength(5)
})
