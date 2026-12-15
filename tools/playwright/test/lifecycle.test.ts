import { describe, expect, test } from "bun:test"

import { Effect, Layer } from "effect"

import { type LaunchOutput, Patcher, runCommand } from "../src/patcher.ts"
import { openDesktop } from "../src/run.ts"

const RUN = "chatgpt-mod-automation-test"

/** A patcher that records its calls and launches nothing. */
const fakePatcher = (events: Array<string>, launchDelay: number) =>
  Layer.succeed(Patcher, {
    launch: (options) =>
      Effect.gen(function* () {
        events.push("launch")
        yield* Effect.sleep(launchDelay)
        const launched: LaunchOutput = {
          pid: 1,
          run: RUN,
          port: options.port,
          profileDir: "/nonexistent/" + RUN + "/home/profile",
          log: "/nonexistent/launch.log",
          injected: 1,
        }
        return launched
      }),
    stop: (run) =>
      Effect.sync(() => {
        events.push("stop " + run)
      }),
  })

describe("desktop start", () => {
  test("a start cancelled during the launch stops the run once the patcher reports it", async () => {
    const events: Array<string> = []
    const start = openDesktop(
      {},
      {
        // Aborted while the fake launch is still running.
        signal: AbortSignal.timeout(50),
        patcher: fakePatcher(events, 300),
        onLaunch: (launched) => {
          events.push("reported " + launched.run)
        },
      },
    )
    expect(
      await start.then(
        () => "started",
        () => "cancelled",
      ),
    ).toBe("cancelled")
    expect(events).toEqual(["launch", "reported " + RUN, "stop " + RUN])
  })
})

describe("patcher command", () => {
  test("is stopped after its timeout", async () => {
    const started = Date.now()
    const result = await Effect.runPromise(
      runCommand([Bun.which("bun") ?? "bun", "-e", "setTimeout(() => {}, 20000)"], 200),
    )
    expect(result.timedOut).toBe(true)
    expect(Date.now() - started).toBeLessThan(10_000)
  })

  test("returns the output of a command that ends in time", async () => {
    const result = await Effect.runPromise(
      runCommand([Bun.which("bun") ?? "bun", "-e", "console.log('ready')"], 10_000),
    )
    expect(result).toMatchObject({ stdout: "ready\n", code: 0, timedOut: false })
  })
})
