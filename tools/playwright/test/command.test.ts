import { describe, expect, test } from "bun:test"

import { Effect } from "effect"

import { runCommand } from "../src/patcher.ts"

// Each test starts a Bun process, which a loaded runner can take seconds to start. The tests allow
// it 15 s, more than the 5 s a Bun test gets by default.
const COMMAND_TEST_TIMEOUT = 15_000

describe("patcher command", () => {
  test(
    "is stopped after its timeout",
    async () => {
      const started = Date.now()
      const result = await Effect.runPromise(
        runCommand([Bun.argv[0] ?? "bun", "-e", "setTimeout(() => {}, 20000)"], 200),
      )
      expect(result.timedOut).toBe(true)
      expect(Date.now() - started).toBeLessThan(10_000)
    },
    COMMAND_TEST_TIMEOUT,
  )

  test(
    "returns the output of a command that ends in time",
    async () => {
      const result = await Effect.runPromise(
        runCommand([Bun.argv[0] ?? "bun", "-e", "console.log('ready')"], 10_000),
      )
      expect(result).toMatchObject({ stdout: "ready\n", code: 0, timedOut: false })
    },
    COMMAND_TEST_TIMEOUT,
  )

  // Windows has no SIGTERM handler: Bun ends the command at once. The harness relies on this
  // grace only on macOS, the one platform with disposable launches.
  test.skipIf(navigator.platform.startsWith("Win"))(
    "keeps the report of a command that ends within the grace after SIGTERM",
    async () => {
      const script =
        "process.on('SIGTERM', () => setTimeout(() => { console.log('stopped'); process.exit(0) }, 300)); setTimeout(() => {}, 20000)"
      const result = await Effect.runPromise(
        runCommand([Bun.argv[0] ?? "bun", "-e", script], 200, 10_000),
      )
      expect(result).toMatchObject({ stdout: "stopped\n", code: 0, timedOut: true })
    },
    COMMAND_TEST_TIMEOUT,
  )

  test(
    "kills a command that ignores SIGTERM once the grace is over",
    async () => {
      const started = Date.now()
      const script = "process.on('SIGTERM', () => {}); setTimeout(() => {}, 20000)"
      const result = await Effect.runPromise(
        runCommand([Bun.argv[0] ?? "bun", "-e", script], 200, 300),
      )
      expect(result.timedOut).toBe(true)
      expect(result.code).not.toBe(0)
      expect(Date.now() - started).toBeLessThan(10_000)
    },
    COMMAND_TEST_TIMEOUT,
  )
})
