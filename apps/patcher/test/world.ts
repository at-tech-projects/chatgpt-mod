import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, FileSystem, Layer, Path } from "effect"
import type { Scope } from "effect"

import { type Layout, LayoutLive } from "../src/layout.ts"
import { type AppProcess, AppProcesses } from "../src/processes.ts"
import { StoreApp } from "../src/store.ts"
import { makeAsar, makeExe } from "./fixtures.ts"

export interface World {
  readonly root: string
  readonly storeVersion: { current: string }
  readonly processes: Array<AppProcess>
  readonly started: Array<{
    readonly exe: string
    readonly args: ReadonlyArray<string>
    readonly env: object
  }>
  readonly stopped: Array<number>
}

/** Fake Store install (two versions), a build output and empty user directories. */
const makeWorld = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-install-" })
  for (const version of ["1.0.0.0", "1.1.0.0"]) {
    const app = path.join(root, "WindowsApps", `OpenAI.Codex_${version}`, "app")
    const asar = makeAsar({
      "package.json": JSON.stringify({ main: ".vite/build/early-bootstrap.js" }),
      ".vite/build/early-bootstrap.js": `start("${version}")`,
    })
    yield* fs.makeDirectory(path.join(app, "resources"), { recursive: true })
    yield* fs.writeFile(path.join(app, "resources", "app.asar"), asar.bytes)
    yield* fs.writeFile(path.join(app, "ChatGPT.exe"), makeExe(asar.headerHash))
    yield* fs.writeFileString(path.join(app, "chrome.dll"), "engine")
  }
  yield* fs.makeDirectory(path.join(root, "dist", "loader"), { recursive: true })
  yield* fs.writeFileString(path.join(root, "dist", "loader", "loader.cjs"), "loader()")
  yield* fs.writeFileString(path.join(root, "dist", "loader", "renderer-host.js"), "host()")
  yield* fs.makeDirectory(path.join(root, "dist", "plugins", "demo"), { recursive: true })
  yield* fs.writeFileString(path.join(root, "dist", "plugins", "demo", "renderer.js"), "demo()")
  const world: World = {
    root,
    storeVersion: { current: "1.0.0.0" },
    processes: [],
    started: [],
    stopped: [],
  }
  return world
})

const services = (world: World) =>
  Layer.mergeAll(
    LayoutLive.pipe(
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({
            LOCALAPPDATA: `${world.root}/local`,
            APPDATA: `${world.root}/roaming`,
            CHATGPT_MOD_DIST: `${world.root}/dist`,
          }),
        ),
      ),
    ),
    Layer.succeed(StoreApp, {
      detect: Effect.sync(() => ({
        version: world.storeVersion.current,
        location: `${world.root}/WindowsApps/OpenAI.Codex_${world.storeVersion.current}`,
      })),
    }),
    Layer.succeed(AppProcesses, {
      list: Effect.sync(() => world.processes),
      stop: (ids) => Effect.sync(() => world.stopped.push(...ids)),
      start: (exe, args, env) => Effect.sync(() => world.started.push({ exe, args, env })),
    }),
  )

type Services = BunServices.BunServices | Layout | StoreApp | AppProcesses | Scope.Scope

/** Runs \`body\` against a fresh fake Store install, build output and user directories. */
export const scenario = <A, E>(body: (world: World) => Effect.Effect<A, E, Services>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const world = yield* makeWorld
      return yield* body(world).pipe(Effect.provide(services(world)))
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )

export const read = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.readFile(file)
  })
