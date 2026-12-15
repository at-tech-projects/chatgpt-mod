import { BunServices } from "@effect/platform-bun"
import {
  Clock,
  ConfigProvider,
  Console,
  Context,
  Duration,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Scheduler,
  Sink,
  Stream,
} from "effect"
import type { Scope } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { TestClock } from "effect/testing"

import { automationMarker } from "../../src/distributions/macos/automation.ts"
import { bundleName, MacLayoutLive } from "../../src/distributions/macos/layout.ts"
import type { Layout } from "../../src/layout.ts"

interface FakeCopy {
  readonly id: number
  readonly exe: string
  /** Command line. Absent when the process left `ps` between both listings. */
  readonly args?: string
  /** Survives TERM. Only KILL ends it. */
  readonly ignoresTerm?: boolean
  /** Parent process id, 1 when absent. */
  readonly ppid?: number
}

/**
 * A fake macOS session: real temporary folders, faked `ps`, `kill`, `lsof` and codesign. A
 * process holds a file in a folder when its executable lives there.
 */
export interface MacWorld {
  readonly root: string
  readonly temp: string
  /** Executable of the current bundle and of an older one, both real files. */
  readonly exe: string
  readonly oldExe: string
  readonly processes: Array<FakeCopy>
  /** Processes that start once `after` `ps` listings have been answered. */
  readonly arrivals: Array<{ readonly after: number; readonly process: FakeCopy }>
  readonly killed: Array<number>
  /** Every faked command, as `command args...`. */
  readonly commands: Array<string>
  /** Lines written to stderr through Console.error. */
  readonly stderr: Array<string>
  /** Clock time each `ps` listing takes, in milliseconds. 0 by default. */
  listingTime: number
}

/**
 * Real work in flight in a fake session: file system calls and the real `rmdir` processes.
 * onTestClock keeps the test clock still while it is not 0.
 */
class RealWork extends Context.Service<RealWork, { inFlight: number }>()(
  "@chatgpt-mod/patcher/test/RealWork",
) {}

/** Runs `effect` while `work` counts it in flight. */
const counted = <A, E, R>(work: RealWork["Service"], effect: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Effect.sync(() => work.inFlight++),
    () => effect,
    () => Effect.sync(() => work.inFlight--),
  )

/** `fs` whose calls returning an effect count as real work. */
const countedFileSystem = (work: RealWork["Service"], fs: FileSystem.FileSystem) =>
  new Proxy(fs, {
    get: (target, key) => {
      const method: unknown = Reflect.get(target, key)
      if (typeof method !== "function") return method
      return (...args: unknown[]) => {
        const result: unknown = Reflect.apply(method, target, args)
        // oxlint-disable-next-line effecttsgo/any-unknown-in-error-context -- counts every call, whatever its types
        return Effect.isEffect(result) ? counted(work, result) : result
      }
    },
  })

const encoder = new TextEncoder()

const handle = (stdout: string, code: number) =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(0),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(code)),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: Stream.make(encoder.encode(stdout)),
    stderr: Stream.empty,
    all: Stream.make(encoder.encode(stdout)),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  })

/** Answers `ps` once the processes due after `answered` listings have started. */
const listProcesses = (world: MacWorld, args: readonly string[], answered: number) => {
  for (const arrival of world.arrivals.filter(({ after }) => after <= answered)) {
    world.arrivals.splice(world.arrivals.indexOf(arrival), 1)
    world.processes.push(arrival.process)
  }
  const columns = args.at(-1)
  const lines = world.processes.flatMap((p) => {
    if (columns === "ppid=,pid=,comm=") return ["  " + (p.ppid ?? 1) + " " + p.id + " " + p.exe]
    const value = columns === "pid=,args=" ? p.args : p.exe
    return value === undefined ? [] : ["  " + p.id + " " + value]
  })
  return handle(lines.join("\n"), 0)
}

/** `kill -TERM|-KILL ids...` signals each listed process and fails if one was missing. */
const killProcesses = (world: MacWorld, signal: string, ids: readonly number[]) => {
  let missing = false
  for (const id of ids) {
    const at = world.processes.findIndex((p) => p.id === id)
    if (at === -1) missing = true
    else if (signal === "-KILL" || world.processes[at]?.ignoresTerm !== true) {
      world.processes.splice(at, 1)
      world.killed.push(id)
    }
  }
  return handle("", missing ? 1 : 0)
}

/**
 * `lsof -nP -Fp +D folder` lists the processes that hold a file in the folder. Like lsof 4.91
 * on macOS, it exits with 1 whether or not it lists one.
 */
const openFiles = (world: MacWorld, args: readonly string[]) => {
  const folder = args.at(-1) + "/"
  const holders = world.processes.filter((p) => p.exe.startsWith(folder))
  return handle(holders.map((p) => "p" + p.id + "\nftxt\n").join(""), 1)
}

/**
 * `rmdir` stays real so removals act on the temporary folders. It counts as real work until it
 * exits. The rest is answered here.
 */
const fakeSpawner = (world: MacWorld, work: RealWork["Service"]) =>
  Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    Effect.gen(function* () {
      const real = yield* ChildProcessSpawner.ChildProcessSpawner
      let listings = 0
      return ChildProcessSpawner.make((command) => {
        if (command._tag !== "StandardCommand") return real.spawn(command)
        if (command.command === "/bin/rmdir")
          return counted(
            work,
            real.spawn(command).pipe(
              Effect.flatMap((child) => child.exitCode),
              Effect.map((code) => handle("", code)),
            ),
          )
        const { args } = command
        world.commands.push([command.command, ...args].join(" "))
        if (command.command === "/bin/ps")
          return Effect.sleep(world.listingTime).pipe(
            Effect.andThen(Effect.sync(() => listProcesses(world, args, listings++))),
          )
        const [signal = "", ...ids] = args
        if (command.command === "/bin/kill" && ["-TERM", "-KILL"].includes(signal))
          return Effect.succeed(killProcesses(world, signal, ids.map(Number)))
        if (command.command === "/usr/sbin/lsof") return Effect.succeed(openFiles(world, args))
        return Effect.succeed(handle("", 127))
      })
    }),
  )

/** Command line of a copy started with this Chromium profile, as `ps` prints it. */
export const copyArgs = (exe: string, profileDir: string, port?: number) =>
  [
    exe,
    "--user-data-dir=" + profileDir,
    ...(port === undefined
      ? []
      : ["--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + String(port)]),
  ].join(" ")

/** Creates a marked disposable profile, as automationRoot would, marked `age` ms ago. */
export const makeRun = (
  world: MacWorld,
  name: string,
  options?: { owner?: string; age?: number },
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const dir = world.temp + "/" + name
    yield* fs.makeDirectory(dir + "/home/profile", { recursive: true })
    yield* fs.makeDirectory(dir + "/tmp", { recursive: true })
    yield* fs.writeFileString(dir + "/home/profile/Preferences", "{}")
    yield* fs.writeFileString(dir + automationMarker, options?.owner ?? world.root)
    const marked = new Date(Date.now() - (options?.age ?? 60 * 60 * 1000))
    yield* fs.utimes(dir + automationMarker, marked, marked)
    return dir
  })

type Services = BunServices.BunServices | Layout | RealWork | Scope.Scope

/** Runs `body` in a fresh fake macOS session whose user home and TMPDIR are temporary. */
export const macScenario = <A, E>(body: (world: MacWorld) => Effect.Effect<A, E, Services>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const base = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-runs-" }),
      )
      const home = base + "/user"
      const root = home + "/Library/Application Support/chatgpt-mod"
      const temp = base + "/tmp"
      const bundle = (hex: string) =>
        root + "/app-" + hex.repeat(64) + "/" + bundleName + "/Contents/MacOS/ChatGPT"
      const world: MacWorld = {
        root,
        temp,
        exe: bundle("a"),
        oldExe: bundle("b"),
        processes: [],
        arrivals: [],
        killed: [],
        commands: [],
        stderr: [],
        listingTime: 0,
      }
      yield* fs.makeDirectory(temp, { recursive: true })
      for (const exe of [world.exe, world.oldExe]) {
        yield* fs.makeDirectory(exe.slice(0, exe.lastIndexOf("/")), { recursive: true })
        yield* fs.writeFileString(exe, "")
      }
      const work = { inFlight: 0 }
      const config = ConfigProvider.layer(
        ConfigProvider.fromUnknown({ HOME: home, TMPDIR: temp, USER: "demo" }),
      )
      const services = Layer.mergeAll(
        MacLayoutLive.pipe(Layer.provideMerge(config)),
        fakeSpawner(world, work),
      )
      const console: Console.Console = {
        ...globalThis.console,
        error: (...args) => {
          world.stderr.push(args.join(" "))
        },
      }
      return yield* body(world).pipe(
        Effect.provide(services),
        Effect.provideService(FileSystem.FileSystem, countedFileSystem(work, fs)),
        Effect.provideService(RealWork, work),
        Effect.provideService(Console.Console, console),
      )
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )

/** The message of the error `effect` fails with. */
export const failure = <A, E extends { readonly message: string }, R>(
  effect: Effect.Effect<A, E, R>,
) =>
  effect.pipe(
    Effect.flip,
    Effect.map((error) => error.message),
  )

/** Whether `path` exists on the real file system. */
export const exists = (path: string) =>
  Effect.gen(function* () {
    return yield* (yield* FileSystem.FileSystem).exists(path)
  })

/**
 * `parent`, counting the tasks it has queued and not yet run: fibers just forked, resumed or
 * yielding.
 */
const countTasks = (parent: Scheduler.Scheduler) => {
  let queued = 0
  const scheduler: Scheduler.Scheduler = {
    executionMode: parent.executionMode,
    shouldYield: (fiber) => parent.shouldYield(fiber),
    makeDispatcher: () => {
      const dispatcher = parent.makeDispatcher()
      return {
        scheduleTask: (task, priority) => {
          queued++
          dispatcher.scheduleTask(() => {
            queued--
            task()
          }, priority)
        },
        flush: () => {
          dispatcher.flush()
        },
      }
    },
  }
  return { scheduler, queued: () => queued }
}

/**
 * Runs `effect` on a test clock. Once every fiber waits, no real work is in flight and a sleep is
 * pending, the clock moves to the end of the next sleep. The clock time `effect` takes is thus
 * the time it waits, however long the real file system and `rmdir` take to answer.
 */
export const onTestClock = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const work = yield* RealWork
    const tasks = countTasks(yield* Scheduler.Scheduler)
    return yield* Effect.gen(function* () {
      const clock = yield* TestClock.testClockWith(Effect.succeed)
      // End time of each pending sleep.
      const wakes: number[] = []
      const tracked: TestClock.TestClock = {
        ...clock,
        sleep: (duration) =>
          Effect.suspend(() => {
            const end = clock.currentTimeMillisUnsafe() + Duration.toMillis(duration)
            wakes.push(end)
            return clock
              .sleep(duration)
              .pipe(Effect.ensuring(Effect.sync(() => wakes.splice(wakes.indexOf(end), 1))))
          }),
      }
      const fiber = yield* Effect.forkChild(
        effect.pipe(Effect.provideService(Clock.Clock, tracked)),
      )
      while (fiber.pollUnsafe() === undefined) {
        if (tasks.queued() > 0) yield* Effect.yieldNow
        else if (work.inFlight === 0 && wakes.length > 0)
          yield* clock.adjust(Math.min(...wakes) - clock.currentTimeMillisUnsafe())
        else yield* clock.withLive(Effect.sleep("1 millis"))
      }
      return yield* Fiber.join(fiber)
    }).pipe(
      Effect.provide(TestClock.layer()),
      Effect.provideService(Scheduler.Scheduler, tasks.scheduler),
    )
  })

/** Run id of the first disposable run of `crowded`. */
export const runA = "chatgpt-mod-automation-Ab1_x"

/** A persistent development copy, plus two disposable runs, A and B, both running. */
export const crowded = (world: MacWorld) =>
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
export const helper = (id: number, path: string, ignoresTerm = false) => ({
  id,
  exe: path,
  args: path,
  ignoresTerm,
})
