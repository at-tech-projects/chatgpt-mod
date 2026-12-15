import { expect, test } from "bun:test"

import { Effect, Fiber, FileSystem } from "effect"

import { superviseStart } from "../../src/distributions/macos/runs.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"
import type { PreparedCopy } from "../../src/distributions/macos/start.ts"
import {
  crowded,
  exists,
  failure,
  helper,
  macScenario,
  type MacWorld,
  onTestClock,
  runA,
} from "./fake-mac.ts"

/** A launch prepared in `dir`, a disposable run folder, or for the persistent profile. */
const prepared = (world: MacWorld, dir?: string): PreparedCopy => {
  const home = (dir ?? world.root) + "/home"
  return {
    exe: world.exe,
    automation: dir !== undefined,
    run: dir?.slice(world.temp.length + 1),
    mode: dir === undefined ? "development" : "automation",
    profileDir: home + "/profile",
    codexHome: home + "/.codex",
    seeded: undefined,
    log: world.root + "/launch-1.log",
    loaderLog: dir === undefined ? world.root + "/loader-1.log" : dir + "/loader.log",
    port: 9401,
  }
}

test.skipIf(!isMacOS)(
  "a run whose start is not confirmed is stopped and keeps its folder and loader log",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const { a, b } = yield* crowded(world)
        world.processes.push(helper(803, a + "/home/.codex/computer-use/service"))
        const copy = prepared(world, a)
        const { loaderLog, log } = copy
        yield* (yield* FileSystem.FileSystem).writeFileString(loaderLog, "loader started\n")
        // The supervising shell of run A exited before any window. Its copy, 501, still runs.
        const spawned = Effect.succeed({ pid: 400, exitCode: 1 })
        expect(yield* failure(onTestClock(superviseStart(copy, spawned, Effect.succeed)))).toBe(
          "No injection in the main window. See " +
            loaderLog +
            " and " +
            log +
            ". Stopped run " +
            runA +
            ". Its folder stays so that " +
            loaderLog +
            " can be read. Remove it with stop --run " +
            runA,
        )
        // Only the run's own copy and helper stop. The other copies keep running.
        expect(world.killed).toEqual([501, 803])
        expect(world.processes.map((p) => p.id)).toEqual([500, 502])
        expect(yield* exists(loaderLog)).toBe(true)
        expect(yield* exists(b)).toBe(true)
      }),
    )
  },
)

test.skipIf(!isMacOS)(
  "a persistent launch whose start is not confirmed stops nothing",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        yield* crowded(world)
        const copy = prepared(world)
        const spawned = Effect.succeed({ pid: 500, exitCode: 1 })
        expect(yield* failure(superviseStart(copy, spawned, Effect.succeed))).toBe(
          "No injection in the main window. See " + copy.loaderLog + " and " + copy.log,
        )
        expect(world.killed).toEqual([])
      }),
    )
  },
)

test.skipIf(!isMacOS)("every failed confirmation names both logs of the launch", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { a } = yield* crowded(world)
      const injected = "level=INFO message=3 plugin(s) injected into app://-/index.html\n"
      const run = prepared(world, a)
      yield* fs.writeFileString(run.loaderLog, injected)
      // The window appeared, then the supervising shell lost its copy.
      const shell = Effect.succeed({ pid: 400, exitCode: null })
      expect(yield* failure(onTestClock(superviseStart(run, shell, Effect.succeed)))).toStartWith(
        "Automation child exited at startup. See " +
          run.loaderLog +
          " and " +
          run.log +
          ". Stopped run " +
          runA,
      )
      const persistent = prepared(world)
      yield* fs.writeFileString(persistent.loaderLog, injected)
      const gone = Effect.succeed({ pid: 999, exitCode: null })
      expect(yield* failure(onTestClock(superviseStart(persistent, gone, Effect.succeed)))).toBe(
        "Copy exited at startup. See " + persistent.loaderLog + " and " + persistent.log,
      )
    }),
  )
})

test.skipIf(!isMacOS)(
  "an interrupted disposable launch names its run, stops it and keeps its folder",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const { a, b } = yield* crowded(world)
        const copy = prepared(world, a)
        yield* (yield* FileSystem.FileSystem).writeFileString(copy.loaderLog, "loader started\n")
        // The window never appears. SIGTERM from a timeout, or Ctrl+C, interrupts the launch.
        yield* onTestClock(
          Effect.gen(function* () {
            const shell = Effect.succeed({ pid: 400, exitCode: null })
            const launch = yield* Effect.forkChild(superviseStart(copy, shell, Effect.succeed))
            yield* Effect.sleep("2 seconds")
            expect(world.stderr).toEqual(["Run " + runA + " started, waiting for its window"])
            yield* Fiber.interrupt(launch)
          }),
        )
        expect(world.stderr.at(-1)).toBe(
          "Launch interrupted. Stopped run " +
            runA +
            ". Its folder stays so that " +
            copy.loaderLog +
            " can be read. Remove it with stop --run " +
            runA,
        )
        expect(world.killed).toEqual([501])
        expect(world.processes.map((p) => p.id)).toEqual([500, 502])
        for (const dir of [a, b]) expect(yield* exists(dir)).toBe(true)
      }),
    )
  },
)

test.skipIf(!isMacOS)(
  "a disposable run stays supervised until its confirmed start is reported",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const { a } = yield* crowded(world)
        const copy = prepared(world, a)
        const injected = "level=INFO message=3 plugin(s) injected into app://-/index.html\n"
        yield* (yield* FileSystem.FileSystem).writeFileString(copy.loaderLog, injected)
        // The supervising shell, 400, started copy 501, whose window shows the injection.
        const copies = world.processes.map((p) => (p.id === 501 ? { ...p, ppid: 400 } : p))
        world.processes.splice(0, copies.length, ...copies)
        const shell = Effect.succeed({ pid: 400, exitCode: null })
        // A report that ends keeps the run.
        const reported = yield* onTestClock(superviseStart(copy, shell, Effect.succeed))
        expect(reported.pid).toBe(501)
        expect(world.killed).toEqual([])
        // SIGTERM or Ctrl+C while the launch retires older bundles, before any result.
        const confirmed: number[] = []
        const retiring = (started: { readonly pid: number }) =>
          Effect.sync(() => confirmed.push(started.pid)).pipe(Effect.andThen(Effect.never))
        yield* onTestClock(
          Effect.gen(function* () {
            const launch = yield* Effect.forkChild(superviseStart(copy, shell, retiring))
            yield* Effect.sleep("5 seconds")
            yield* Fiber.interrupt(launch)
          }),
        )
        expect(confirmed).toEqual([501])
        expect(world.stderr.at(-1)).toStartWith("Launch interrupted. Stopped run " + runA)
        expect(world.killed).toEqual([501])
        expect(yield* exists(copy.loaderLog)).toBe(true)
      }),
    )
  },
)
