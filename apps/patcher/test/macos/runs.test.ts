import { expect, test } from "bun:test"

import { Clock, Effect, FileSystem } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import {
  automationRun,
  runOfProfile,
  usesProfile,
} from "../../src/distributions/macos/automation.ts"
import { pruneIdleAutomation } from "../../src/distributions/macos/prune.ts"
import {
  copyCommands,
  prepareLaunch,
  retireAfterLaunch,
  runningMacRuns,
  stopEveryCopy,
  stopMacRun,
} from "../../src/distributions/macos/runs.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"
import {
  copyArgs,
  crowded,
  exists,
  failure,
  helper,
  macScenario,
  makeRun,
  onTestClock,
  runA,
} from "./fake-mac.ts"

const temp = "/private/var/folders/xy/T"
const root = "/Users/demo/Library/Application Support/chatgpt-mod"
const exe = root + "/app-" + "a".repeat(64) + "/ChatGPT Mods.app/Contents/MacOS/ChatGPT"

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
  const helperExe = exe.replace("/MacOS/ChatGPT", "/Frameworks/ChatGPT Helper")
  const comm = ["  41 " + exe, "  42 " + helperExe, "  43 " + exe].join("\n")
  const args = ["  41 " + copyArgs(exe, temp + "/" + runA + "/home/profile"), "  42 " + helperExe]
  expect(copyCommands(root, comm, args.join("\n"))).toEqual([
    { id: 41, exe, args: copyArgs(exe, temp + "/" + runA + "/home/profile") },
    { id: 43, exe, args: undefined },
  ])
})

const service = "/home/.codex/computer-use/service"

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
        // The orphans ran from that profile. They stop before it is checked for open files.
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

test.skipIf(!isMacOS)("a disposable profile with an open file stays", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const old = yield* makeRun(world, "chatgpt-mod-automation-old")
      // lsof lists this process and still exits with 1.
      world.processes.push(helper(800, old + service))
      expect(yield* onTestClock(pruneIdleAutomation([], Date.now()))).toMatchObject([
        { path: old, removed: false, keptBecause: "A process has a file open in the folder" },
      ])
      expect(yield* exists(old)).toBe(true)
      world.processes.splice(0)
      expect(yield* pruneIdleAutomation([], Date.now())).toMatchObject([
        { path: old, removed: true },
      ])
      expect(yield* exists(old)).toBe(false)
    }),
  )
})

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

/** Runs `effect` and returns its outcome with the clock time it took, in seconds. */
const timed = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const start = yield* Clock.currentTimeMillis
    const outcome = yield* Effect.result(effect)
    return { outcome, seconds: ((yield* Clock.currentTimeMillis) - start) / 1000 }
  })

test.skipIf(!isMacOS)(
  "clock time counts only the waits, however slowly real work answers",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        // Each round waits 100 ms, then runs a real rmdir and a real file system call.
        const rounds = Effect.gen(function* () {
          for (let round = 0; round < 20; round++) {
            yield* Effect.sleep("100 millis")
            yield* spawner.exitCode(ChildProcess.make("/bin/rmdir", [world.temp + "/missing"]))
            yield* fs.exists(world.temp)
          }
        })
        expect((yield* onTestClock(timed(rounds))).seconds).toBe(2)
        // A fiber forked beside a longer wait ends its rounds before that wait does.
        const beside = Effect.gen(function* () {
          let ended = false
          const end = Effect.sync(() => {
            ended = true
          })
          yield* Effect.forkChild(rounds.pipe(Effect.andThen(end)))
          yield* Effect.sleep("3 seconds")
          return ended
        })
        expect(yield* onTestClock(beside)).toBe(true)
      }),
    )
  },
)

test.skipIf(!isMacOS)("stop --run waits a bounded time, however slowly ps answers", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const { a } = yield* crowded(world)
      world.listingTime = 300
      // Copy 501 survives TERM. After a few checks of two listings each, eight seconds of
      // waiting and a last check, the stop refuses. Counting 40 checks would take 34 seconds.
      const copies = world.processes.map((p) => (p.id === 501 ? { ...p, ignoresTerm: true } : p))
      world.processes.splice(0, copies.length, ...copies)
      const survivor = yield* onTestClock(timed(stopMacRun(runA)))
      expect(survivor.outcome._tag).toBe("Failure")
      expect(survivor.seconds).toBeGreaterThanOrEqual(8)
      expect(survivor.seconds).toBeLessThan(12)
      // Copy 501 exits on TERM and its helper survives TERM. After the copy checks, one second,
      // then four seconds of waiting and a last listing before KILL.
      const exiting = world.processes.map((p) => (p.id === 501 ? { ...p, ignoresTerm: false } : p))
      world.processes.splice(0, exiting.length, ...exiting)
      world.processes.push(helper(803, a + "/home/.codex/computer-use/service", true))
      const lingering = yield* onTestClock(timed(stopMacRun(runA)))
      expect(lingering.outcome._tag).toBe("Success")
      expect(world.killed).toEqual([501, 803])
      expect(lingering.seconds).toBeGreaterThanOrEqual(5)
      expect(lingering.seconds).toBeLessThan(11)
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

test.skipIf(!isMacOS)(
  "plain stop still stops every copy and helper, then cleans every profile",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const { a, b } = yield* crowded(world)
        world.processes.push(
          helper(801, world.root + service),
          // This helper survives TERM and keeps a file open in the profile of run A.
          helper(802, a + service, true),
          helper(803, b + "/home/.cache/runtime/node"),
          helper(804, world.temp + "/chatgpt-mod-automation-gone" + service),
        )
        const result = yield* onTestClock(stopEveryCopy)
        expect(result).toMatchObject({
          stopped: [500, 501, 502],
          helpers: [801, 802, 803, 804],
        })
        // The copies and the helpers get TERM. Only the helper that survives it gets KILL.
        expect(world.killed).toEqual([500, 501, 502, 801, 803, 804, 802])
        expect(world.processes).toEqual([])
        // The helpers stop before the profiles are checked for open files.
        expect(result.automation.map((item) => item.removed)).toEqual([true, true])
        expect(yield* exists(a)).toBe(false)
        expect(yield* exists(b)).toBe(false)
      }),
    )
  },
)
