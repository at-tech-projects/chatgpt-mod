import { expect, test } from "bun:test"

import { Effect } from "effect"

import { localGuards } from "../../src/sessions/guard-config.ts"
import { restoreBeforeNavigation } from "../../src/sessions/guard-recovery.ts"

test("native auto-resume waits only for the matching parent while the guard is being restored", async () => {
  let intercept: (value: unknown) => unknown
  const calls: string[] = []
  const route = { threadId: "parent" }
  const run = async () => {
    const guarded = { ...route, ...localGuards.windows.flags, excludeTurns: true }
    const withChild = {
      ...guarded,
      config: { ...guarded.config, agents: { default_subagent_model: "work" } },
    }
    const native = [
      route,
      { ...route, developerInstructions: guarded.developerInstructions },
      { ...guarded, sandbox: "workspace-write" },
      { ...guarded, config: { ...guarded.config, hooks: {} } },
    ]
    const pending = Promise.all(
      native.map(async (params) => {
        expect(await intercept(params)).toBe(params)
        calls.push("native")
      }),
    )
    const other = { threadId: "other" }
    expect(await intercept(other)).toBe(other)
    expect(await intercept(guarded)).toBe(guarded)
    expect(await intercept(withChild)).toBe(withChild)
    const capacity = {
      ...guarded,
      config: { ...guarded.config, agents: { max_concurrent_threads_per_session: 12 } },
    }
    expect(await intercept(capacity)).toBe(capacity)
    calls.push("ready")
    return { pending }
  }
  let finished: ReturnType<typeof run> | undefined
  await Effect.runPromise(
    restoreBeforeNavigation(
      {
        interceptRequests: (method, transform) =>
          Effect.sync(() => {
            expect(method).toBe("thread/resume")
            intercept = transform
            return { _tag: "Supported" as const }
          }),
      },
      "parent",
      Effect.promise(async () => {
        finished = run()
        await finished
      }),
      localGuards.windows,
    ),
  )
  await (
    await finished
  )?.pending
  expect(calls).toEqual(["ready", "native", "native", "native", "native"])
})
