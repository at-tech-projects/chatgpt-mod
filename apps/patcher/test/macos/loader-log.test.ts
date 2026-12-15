import { expect, test } from "bun:test"

import { LOADER_LOG_ENV } from "@chatgpt-mod/protocol"
import { Effect, FileSystem } from "effect"

import {
  createLoaderLog,
  injectedCount,
  launchLogs,
  waitForWindow,
} from "../../src/distributions/macos/loader-log.ts"
import { launchEnvironment } from "../../src/distributions/macos/processes.ts"
import { stopMacRun } from "../../src/distributions/macos/runs.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"
import { Layout } from "../../src/layout.ts"
import { macScenario, makeRun } from "./fake-mac.ts"

const root = "/Users/demo/Library/Application Support/chatgpt-mod"
const temp = "/private/var/folders/xy/T"
const official = "/Applications/ChatGPT.app"
const injection = (count: number) =>
  "level=INFO message=" + String(count) + " plugin(s) injected into app://-/index.html\n"

const failure = <A, E extends { readonly message: string }, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.flip,
    Effect.map((error) => error.message),
  )

test("every launch names its own loader log, never the shared one of dist/", () => {
  const runA = temp + "/chatgpt-mod-automation-A"
  const runB = temp + "/chatgpt-mod-automation-B"
  const logs = [
    launchLogs(root, runA, true, "1"),
    launchLogs(root, runB, true, "2"),
    launchLogs(root, root, false, "3"),
    launchLogs(root, root, false, "4"),
  ]
  expect(logs[0]).toEqual({ log: root + "/launch-1.log", loaderLog: runA + "/loader.log" })
  expect(logs[2]).toEqual({ log: root + "/launch-3.log", loaderLog: root + "/loader-3.log" })
  const files = logs.map(({ loaderLog }) => loaderLog)
  expect(new Set(files).size).toBe(files.length)
  for (const file of files) expect(file).not.toContain("/dist/loader/")
})

test("startup requires a main page injection even when the graphics prewarmer is ready", () => {
  const prewarm = "15 plugin(s) injected into app://-/graphics-prewarmer.html"
  expect(injectedCount(prewarm)).toBeUndefined()
  expect(injectedCount("loader started")).toBeUndefined()
  expect(
    injectedCount(prewarm + "\n15 plugin(s) injected into app://-/index.html?restoreLastRoute=1"),
  ).toBe(15)
  expect(injectedCount("0 plugin(s) injected into app://-/index.html")).toBe(0)
})

// The macOS layout refuses the home of other systems, like the other macOS fakes.
test.skipIf(!isMacOS)("the copy receives the loader log of its launch", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const run = yield* makeRun(world, "chatgpt-mod-automation-A")
      const disposable = yield* launchEnvironment(true, official, run, run + "/loader.log")
      expect(disposable.env[LOADER_LOG_ENV]).toBe(run + "/loader.log")
      expect(disposable.env.HOME).toBe(run + "/home")
      const loaderLog = world.root + "/loader-b.log"
      const persistent = yield* launchEnvironment(true, official, world.root, loaderLog)
      expect(persistent.env[LOADER_LOG_ENV]).toBe(loaderLog)
      expect(persistent.loader).toBe((yield* Layout).distLoaderDir)
    }),
  )
})

// The macOS layout refuses the home of other systems, like the other macOS fakes.
test.skipIf(!isMacOS)("two launches never confirm their start from each other's log", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const run = yield* makeRun(world, "chatgpt-mod-automation-A")
      yield* fs.makeDirectory(world.root, { recursive: true })
      const a = launchLogs(world.root, run, true, "a")
      const b = launchLogs(world.root, world.root, false, "b")
      yield* createLoaderLog(a.loaderLog)
      yield* createLoaderLog(b.loaderLog)
      // Copy B reloads its main window while launch A waits for its own copy.
      yield* fs.writeFileString(b.loaderLog, injection(15), { flag: "a" })
      expect(yield* failure(waitForWindow(a.loaderLog, a.log))).toBe(
        "No injection in the main window. See " + a.loaderLog + " and " + a.log,
      )
      expect(yield* waitForWindow(b.loaderLog, b.log)).toBe(15)
      yield* fs.writeFileString(a.loaderLog, injection(3), { flag: "a" })
      expect(yield* waitForWindow(a.loaderLog, a.log)).toBe(3)
      expect(yield* waitForWindow(b.loaderLog, b.log)).toBe(15)
    }),
  )
})

// The macOS layout refuses the home of other systems, like the other macOS fakes.
test.skipIf(!isMacOS)(
  "a loader log is created empty and never over an entry or through a link",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(world.root, { recursive: true })
        const fresh = world.root + "/loader-fresh.log"
        yield* createLoaderLog(fresh)
        expect(yield* fs.readFileString(fresh)).toBe("")
        expect(yield* failure(createLoaderLog(fresh))).toBe("Unsafe path: " + fresh)

        const target = world.temp + "/elsewhere.log"
        yield* fs.writeFileString(target, "kept")
        const link = world.root + "/loader-link.log"
        yield* fs.symlink(target, link)
        expect(yield* failure(createLoaderLog(link))).toBe("Unsafe path: " + link)
        expect(yield* fs.readFileString(target)).toBe("kept")

        yield* fs.makeDirectory(world.temp + "/real", { recursive: true })
        yield* fs.symlink(world.temp + "/real", world.temp + "/linked")
        const redirected = world.temp + "/linked/loader.log"
        expect(yield* failure(createLoaderLog(redirected))).toBe("Unsafe path: " + redirected)
        expect(yield* fs.exists(world.temp + "/real/loader.log")).toBe(false)
      }),
    )
  },
)

// The macOS layout refuses the home of other systems, like the other macOS fakes.
test.skipIf(!isMacOS)("stop --run removes the run folder with its loader log", async () => {
  await macScenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const run = yield* makeRun(world, "chatgpt-mod-automation-A")
      yield* createLoaderLog(launchLogs(world.root, run, true, "a").loaderLog)
      const result = yield* stopMacRun("chatgpt-mod-automation-A")
      expect(result.stopped).toEqual([])
      expect(result.automation[0]?.removed).toBe(true)
      expect(yield* fs.exists(run)).toBe(false)
    }),
  )
})
