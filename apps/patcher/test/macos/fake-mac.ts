import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, FileSystem, Layer, Sink, Stream } from "effect"
import type { Scope } from "effect"
import { ChildProcessSpawner } from "effect/process"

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
}

/** A fake macOS session: real temporary folders, faked `ps`, `kill`, `lsof` and codesign. */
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
}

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
  const column = args.at(-1) === "pid=,args=" ? "args" : "exe"
  const lines = world.processes.flatMap((p) => {
    const value = p[column]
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

/** `rmdir` stays real so removals act on the temporary folders. The rest is answered here. */
const fakeSpawner = (world: MacWorld) =>
  Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    Effect.gen(function* () {
      const real = yield* ChildProcessSpawner.ChildProcessSpawner
      let listings = 0
      return ChildProcessSpawner.make((command) => {
        if (command._tag !== "StandardCommand" || command.command === "/bin/rmdir")
          return real.spawn(command)
        const { args } = command
        world.commands.push([command.command, ...args].join(" "))
        if (command.command === "/bin/ps")
          return Effect.succeed(listProcesses(world, args, listings++))
        const [signal = "", ...ids] = args
        if (command.command === "/bin/kill" && ["-TERM", "-KILL"].includes(signal))
          return Effect.succeed(killProcesses(world, signal, ids.map(Number)))
        // lsof exits with 1 when no process holds a file in the folder.
        if (command.command === "/usr/sbin/lsof") return Effect.succeed(handle("", 1))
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

type Services = BunServices.BunServices | Layout | Scope.Scope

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
      }
      yield* fs.makeDirectory(temp, { recursive: true })
      for (const exe of [world.exe, world.oldExe]) {
        yield* fs.makeDirectory(exe.slice(0, exe.lastIndexOf("/")), { recursive: true })
        yield* fs.writeFileString(exe, "")
      }
      const config = ConfigProvider.layer(
        ConfigProvider.fromUnknown({ HOME: home, TMPDIR: temp, USER: "demo" }),
      )
      const services = Layer.mergeAll(
        MacLayoutLive.pipe(Layer.provideMerge(config)),
        fakeSpawner(world),
      )
      return yield* body(world).pipe(Effect.provide(services))
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
