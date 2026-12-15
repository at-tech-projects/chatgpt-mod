import { expect, test } from "bun:test"

import { Effect, Fiber, FileSystem } from "effect"
import { TestClock } from "effect/testing"

import {
  automationRun,
  runOfProfile,
  usesProfile,
} from "../../src/distributions/macos/automation.ts"
import { stopMac } from "../../src/distributions/macos/processes.ts"
import { pruneIdleAutomation, pruneMacAutomation } from "../../src/distributions/macos/prune.ts"
import {
  copyCommands,
  prepareLaunch,
  retireAfterLaunch,
  runningMacRuns,
  stopMacRun,
  superviseStart,
} from "../../src/distributions/macos/runs.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"
import type { PreparedCopy } from "../../src/distributions/macos/start.ts"
import { copyArgs, macScenario, makeRun, type MacWorld } from "./fake-mac.ts"

const temp = "/private/var/folders/xy/T"
const root = "/Users/demo/Library/Application Support/chatgpt-mod"
const exe = root + "/app-" + "a".repeat(64) + "/ChatGPT Mods.app/Contents/MacOS/ChatGPT"
const runA = "chatgpt-mod-automation-Ab1_x"

test("a run owns a copy only through its single --user-data-dir argument", () => {
  const profile = (name: string) => temp + "/" + name + "/home/profile"
  // launch prints this id. stop --run and status recover it from the command line.
  expect(runOfProfile(profile(runA))).toBe(runA)
  expect(automationRun(temp, copyArgs(exe, profile(runA), 9333))).toBe(runA)
  expect(automationRun(temp, copyArgs(exe, profile(runA)))).toBe(runA)
  // The persistent development copy and foreign locations own no run.
  expect(automationRun(temp, copyArgs(exe, root + "/home/profile"))).toBeUndefined()
  expect(automationRun("/tmp", copyArgs(exe, profile(runA)))).toBeUndefined()
  expect(automationRun(temp, copyArgs(exe, temp + "/other-run/home/profile"))).toBeUndefined()
  expect(automationRun(temp, copyArgs(exe, profile(runA) + "-x"))).toBeUndefined()
  expect(automationRun(temp, copyArgs(exe, temp + "/" + runA))).toBeUndefined()
  expect(
    automationRun(temp, copyArgs(exe, profile(runA)) + " --user-data-dir=" + profile("b")),
  ).toBeUndefined()
  expect(automationRun(temp, exe)).toBeUndefined()

  const args = copyArgs(exe, profile(runA + "d"), 9333)
  expect(usesProfile(args, temp + "/" + runA + "d")).toBe(true)
  expect(usesProfile(args, temp + "/" + runA)).toBe(false)
  expect(usesProfile(copyArgs(exe, root + "/home/profile"), root)).toBe(true)
})

test("command lines join the copies selected by executable, helpers stay out", () => {
  const helper = exe.replace("/MacOS/ChatGPT", "/Frameworks/ChatGPT Helper")
  const comm = ["  41 " + exe, "  42 " + helper, "  43 " + exe].join("\n")
  const args = ["  41 " + copyArgs(exe, temp + "/" + runA + "/home/profile"), "  42 " + helper]
  expect(copyCommands(root, comm, args.join("\n"))).toEqual([
    { id: 41, exe, args: copyArgs(exe, temp + "/" + runA + "/home/profile") },
    { id: 43, exe, args: undefined },
  ])
})

const failure = <A, E extends { readonly message: string }, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.flip,
    Effect.map((error) => error.message),
  )

const exists = (path: string) =>
  Effect.gen(function* () {
    return yield* (yield* FileSystem.FileSystem).exists(path)
  })

/**
 * Runs `effect` on a test clock, advanced in steps while it waits between retries and signals.
 * The real file system answers between two steps.
 */
const onTestClock = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(effect)
    while (fiber.pollUnsafe() === undefined) {
      yield* TestClock.adjust("200 millis")
      yield* TestClock.withLive(Effect.sleep("1 millis"))
    }
    return yield* Fiber.join(fiber)
  }).pipe(Effect.provide(TestClock.layer()))

/** A persistent development copy, plus two disposable runs, A and B, both running. */
const crowded = (world: MacWorld) =>
  Effect.gen(function* () {
    const a = yield* makeRun(world, runA)
    const b = yield* makeRun(world, "chatgpt-mod-automation-B")
    world.processes.push(
      { id: 500, exe: world.exe, args: copyArgs(world.exe, world.root + "/home/profile", 9333) },
      { id: 501, exe: world.exe, args: copyArgs(world.exe, a + "/home/profile", 9401) },
      { id: 502, exe: world.oldExe, args: copyArgs(world.oldExe, b + "/home/profile", 9402) },
    )
    return { a, b }
  })

/** A helper process left or started by a copy, as `ps` lists it. */
const helper = (id: number, path: string, ignoresTerm = false) => ({
  id,
  exe: path,
  args: path,
  ignoresTerm,
})

const service = "/home/.codex/computer-use/service"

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
  "only a disposable launch may start next to other copies, and it spares their profiles",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const { a, b } = yield* crowded(world)
        const orphan = yield* makeRun(world, "chatgpt-mod-automation-orphan")
        const starting = yield* makeRun(world, "chatgpt-mod-automation-starting", { age: 5000 })
        world.processes.push(
          helper(801, world.root + service),
          helper(802, a + service),
          helper(803, orphan + service),
          helper(804, orphan + "/home/.cache/runtime/node", true),
        )

        expect(yield* failure(prepareLaunch(false))).toBe("Run chatgpt-mod stop first")
        expect(yield* onTestClock(prepareLaunch(true))).toEqual({ shared: true })

        // The helpers of the persistent copy and of run A stay. The orphans get TERM, then KILL.
        expect(world.killed).toEqual([803, 804])
        expect(world.processes.map((p) => p.id)).toEqual([500, 501, 502, 801, 802])
        expect(yield* exists(orphan)).toBe(false)
        for (const dir of [a, b, starting]) expect(yield* exists(dir)).toBe(true)
        expect((yield* runningMacRuns).map((copy) => copy.run)).toEqual([
          undefined,
          runA,
          "chatgpt-mod-automation-B",
        ])
      }),
    )
  },
)

test.skipIf(!isMacOS)(
  "a copy without a readable command line keeps every disposable profile",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const old = yield* makeRun(world, "chatgpt-mod-automation-old")
        // This copy left ps between the executable and the command line listings.
        world.processes.push({ id: 500, exe: world.exe })
        const running = yield* runningMacRuns
        expect(running).toEqual([{ id: 500, exe: world.exe, args: undefined, run: undefined }])
        expect(yield* pruneIdleAutomation(running, Date.now())).toMatchObject([
          { path: old, removed: false, keptBecause: "a running copy has no readable command line" },
        ])
        expect(yield* exists(old)).toBe(true)
      }),
    )
  },
)

test.skipIf(!isMacOS)(
  "a launch next to other copies keeps the older bundles they may execute",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        yield* crowded(world)
        const bundle = world.exe.replace("/Contents/MacOS/ChatGPT", "")
        world.processes.push({ id: 600, exe: world.exe, args: copyArgs(world.exe, "/x") })
        expect(yield* retireAfterLaunch(bundle, 600, true)).toEqual([])
        // Copies that appeared after the start also keep retirement off.
        expect(yield* retireAfterLaunch(bundle, 600, false)).toEqual([])
        expect(world.commands.some((c) => c.startsWith("/usr/bin/codesign"))).toBe(false)
        expect(yield* exists(world.oldExe)).toBe(true)
      }),
    )
  },
)

test.skipIf(!isMacOS)(
  "a disposable launch alone keeps the profile of a launch in progress",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const old = yield* makeRun(world, "chatgpt-mod-automation-old")
        const recent = yield* makeRun(world, "chatgpt-mod-automation-recent", { age: 5000 })
        expect(yield* prepareLaunch(true)).toEqual({ shared: false })
        expect(yield* exists(old)).toBe(false)
        // Another launch may have marked this folder and not started its copy yet.
        expect(yield* exists(recent)).toBe(true)
      }),
    )
  },
)

test.skipIf(!isMacOS)(
  "helpers stay with copies started during the launch and with runs in progress",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const starting = yield* makeRun(world, "chatgpt-mod-automation-starting", { age: 5000 })
        world.processes.push(
          helper(801, world.root + service),
          helper(802, starting + service),
          helper(803, world.temp + "/chatgpt-mod-automation-gone" + service),
        )
        // The persistent copy starts once the launch has listed the copies.
        world.arrivals.push({
          after: 2,
          process: {
            id: 500,
            exe: world.exe,
            args: copyArgs(world.exe, world.root + "/home/profile"),
          },
        })
        expect(yield* prepareLaunch(true)).toEqual({ shared: false })
        expect(world.killed).toEqual([803])
        expect(world.processes.map((p) => p.id)).toEqual([801, 802, 500])

        // A persistent launch also spares the helpers of a disposable copy started meanwhile.
        world.processes.splice(0)
        const late = yield* makeRun(world, "chatgpt-mod-automation-late")
        world.processes.push(helper(804, late + service))
        world.arrivals.push({
          after: world.commands.filter((c) => c.startsWith("/bin/ps")).length + 1,
          process: { id: 501, exe: world.exe, args: copyArgs(world.exe, late + "/home/profile") },
        })
        expect(yield* prepareLaunch(false)).toEqual({ shared: false })
        expect(world.killed).toEqual([803])
      }),
    )
  },
)

test.skipIf(!isMacOS)(
  "stop --run stops only the copies of that run and removes its profile",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const { a, b } = yield* crowded(world)
        const result = yield* onTestClock(stopMacRun(runA))
        expect(result).toMatchObject({
          run: runA,
          stopped: [501],
          automation: [{ kind: "automation", path: a, removed: true }],
        })
        expect(world.killed).toEqual([501])
        expect(world.processes.map((p) => p.id)).toEqual([500, 502])
        expect(yield* exists(a)).toBe(false)
        expect(yield* exists(b)).toBe(true)
      }),
    )
  },
)

test.skipIf(!isMacOS)("stop --run keeps the folder of a run whose copy survives TERM", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const { a } = yield* crowded(world)
      const copies = world.processes.map((p) => (p.id === 501 ? { ...p, ignoresTerm: true } : p))
      world.processes.splice(0, copies.length, ...copies)
      expect(yield* failure(onTestClock(stopMacRun(runA)))).toBe("The run is still running")
      expect(world.killed).toEqual([])
      expect(world.processes.map((p) => p.id)).toEqual([500, 501, 502])
      expect(yield* exists(a)).toBe(true)
    }),
  )
})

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
        expect(yield* failure(onTestClock(superviseStart(copy, spawned)))).toBe(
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
        expect(yield* failure(superviseStart(copy, spawned))).toBe(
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
      expect(yield* failure(onTestClock(superviseStart(run, shell)))).toStartWith(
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
      expect(yield* failure(onTestClock(superviseStart(persistent, gone)))).toBe(
        "Copy exited at startup. See " + persistent.loaderLog + " and " + persistent.log,
      )
    }),
  )
})

test.skipIf(!isMacOS)("stop --run refuses ids, folders and markers it cannot trust", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      yield* crowded(world)
      for (const id of [
        "",
        "other",
        "chatgpt-mod-automation-",
        "chatgpt-mod-automation-a/b",
        "../chatgpt-mod-automation-a",
        "chatgpt-mod-automation-a b",
      ])
        expect(yield* failure(stopMacRun(id))).toBe("Invalid run id")
      expect(yield* failure(stopMacRun("chatgpt-mod-automation-missing"))).toBe("Unknown run")

      const foreign = yield* makeRun(world, "chatgpt-mod-automation-foreign", {
        owner: world.root + "-other",
      })
      world.processes.push({
        id: 700,
        exe: world.exe,
        args: copyArgs(world.exe, foreign + "/home/profile"),
      })
      expect(yield* failure(stopMacRun("chatgpt-mod-automation-foreign"))).toBe(
        "Run not owned by this installation",
      )

      const unmarked = world.temp + "/chatgpt-mod-automation-unmarked"
      yield* fs.makeDirectory(unmarked + "/home", { recursive: true })
      expect(yield* failure(stopMacRun("chatgpt-mod-automation-unmarked"))).toBe(
        "Run not owned by this installation",
      )

      yield* fs.symlink(world.temp + "/" + runA, world.temp + "/chatgpt-mod-automation-link")
      expect(yield* failure(stopMacRun("chatgpt-mod-automation-link"))).toBe("Unsafe run folder")

      expect(world.killed).toEqual([])
      expect(yield* exists(foreign)).toBe(true)
      expect(yield* exists(world.temp + "/" + runA)).toBe(true)
    }),
  )
})

test.skipIf(!isMacOS)("plain stop still stops every copy and cleans every profile", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const { a, b } = yield* crowded(world)
      expect(yield* onTestClock(stopMac)).toEqual({ stopped: [500, 501, 502] })
      const automation = yield* onTestClock(pruneMacAutomation(true))
      expect(automation.map((item) => item.removed)).toEqual([true, true])
      expect(world.processes).toEqual([])
      expect(yield* exists(a)).toBe(false)
      expect(yield* exists(b)).toBe(false)
    }),
  )
})
