import { describe, expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Layer } from "effect"

import { type LaunchOutput, Patcher, runCommand } from "../src/patcher.ts"
import { openDesktop } from "../src/run.ts"

const RUN = "chatgpt-mod-automation-test"

/** Runs `body` with a temporary folder removed afterwards. */
const withTemp = <A>(body: (dir: string) => Promise<A>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const dir = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-harness-" }),
        )
        return yield* Effect.promise(() => body(dir))
      }),
    ).pipe(Effect.provide(BunServices.layer)),
  )

interface FakeOptions {
  /** Folder of the logs the fake launch writes. */
  readonly dir: string
  readonly launchDelay?: number
  /** Called when the harness stops the run. */
  readonly onStop?: () => void
}

/** A patcher that records its calls and launches nothing. Nothing listens on its port. */
const fakePatcher = (events: Array<string>, options: FakeOptions) =>
  Layer.succeed(Patcher, {
    launch: (launch) =>
      Effect.gen(function* () {
        events.push("launch")
        yield* Effect.sleep(options.launchDelay ?? 0)
        const launched: LaunchOutput = {
          pid: 1,
          run: RUN,
          port: launch.port,
          profileDir: options.dir + "/" + RUN + "/home/profile",
          log: options.dir + "/launch.log",
          loaderLog: options.dir + "/loader.log",
          injected: 1,
        }
        yield* Effect.promise(async () => {
          // The endpoint is announced, but nothing listens on it.
          await Bun.write(
            launched.log,
            "DevTools listening on ws://127.0.0.1:" +
              String(launch.port) +
              "/devtools/browser/fake\n",
          )
          await Bun.write(launched.loaderLog, "injected in app://-/index.html\n")
        })
        return launched
      }),
    stop: (run) =>
      Effect.sync(() => {
        options.onStop?.()
        events.push("stop " + run)
      }),
  })

const outcome = (start: Promise<unknown>) =>
  start.then(
    () => "started",
    () => "failed",
  )

describe("desktop start", () => {
  test("a start cancelled during the launch stops the run once the patcher reports it", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      const start = openDesktop(
        {},
        {
          // Aborted while the fake launch is still running.
          signal: AbortSignal.timeout(50),
          patcher: fakePatcher(events, { dir, launchDelay: 300 }),
          outputs: dir + "/outputs",
          onLaunch: (launched) => {
            events.push("reported " + launched.run)
          },
        },
      )
      expect(await outcome(start)).toBe("failed")
      expect(events).toEqual(["launch", "reported " + RUN, "stop " + RUN])
    }))

  test("keeps the logs of the run in the outputs before stopping it", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      const logs = dir + "/outputs/logs/plugins-demo-test-playwright-smoke"
      const kept = () => Bun.file(logs + "/loader.log").exists()
      let keptBeforeStop = false
      const start = openDesktop(
        { name: "plugins/demo/test/playwright/smoke" },
        {
          patcher: fakePatcher(events, {
            dir,
            onStop: () => {
              keptBeforeStop = Bun.file(logs + "/launch.log").size > 0
            },
          }),
          outputs: dir + "/outputs",
        },
      )
      // Nothing listens on the port of the fake launch: attaching fails and the run stops.
      expect(await outcome(start)).toBe("failed")
      expect(events).toEqual(["launch", "stop " + RUN])
      expect(keptBeforeStop).toBe(true)
      expect(await kept()).toBe(true)
      expect(await Bun.file(logs + "/loader.log").text()).toContain("injected")
    }))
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
