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
  readonly args: string
}

/** A fake macOS session: real temporary folders, faked `ps`, `kill`, `lsof` and codesign. */
export interface MacWorld {
  readonly root: string
  readonly temp: string
  /** Executable of the current bundle and of an older one, both real files. */
  readonly exe: string
  readonly oldExe: string
  readonly processes: Array<FakeCopy>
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

/** `rmdir` stays real so removals act on the temporary folders. The rest is answered here. */
const fakeSpawner = (world: MacWorld) =>
  Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    Effect.gen(function* () {
      const real = yield* ChildProcessSpawner.ChildProcessSpawner
      return ChildProcessSpawner.make((command) => {
        if (command._tag !== "StandardCommand" || command.command === "/bin/rmdir")
          return real.spawn(command)
        const { args } = command
        world.commands.push([command.command, ...args].join(" "))
        if (command.command === "/bin/ps") {
          const column = args.at(-1) === "pid=,args=" ? "args" : "exe"
          return Effect.succeed(
            handle(world.processes.map((p) => "  " + p.id + " " + p[column]).join("\n"), 0),
          )
        }
        if (command.command === "/bin/kill" && args[0] === "-TERM") {
          const id = Number(args[1])
          const at = world.processes.findIndex((p) => p.id === id)
          if (at === -1) return Effect.succeed(handle("", 1))
          world.processes.splice(at, 1)
          world.killed.push(id)
          return Effect.succeed(handle("", 0))
        }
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
