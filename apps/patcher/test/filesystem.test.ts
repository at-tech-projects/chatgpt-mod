import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, FileSystem, Layer, Path } from "effect"
import type { Scope } from "effect"

import { MacLayoutLive } from "../src/distributions/macos/layout.ts"
import { withWindowsProfile } from "../src/distributions/windows/copy/start.ts"
import { checkDirectory, readFile } from "../src/filesystem/paths.ts"
import { Layout } from "../src/layout.ts"
import * as Registry from "../src/registry/files.ts"
import { scenario } from "./support/world.ts"

const temporaryRoot = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-paths-" }))
})

const run = <A, E>(effect: Effect.Effect<A, E, BunServices.BunServices | Scope.Scope>) =>
  Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(BunServices.layer)))

test("shared path checks refuse with their own error, the registry keeps its messages", async () => {
  await run(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* temporaryRoot
      const file = path.join(root, "plain")
      yield* fs.writeFileString(file, "content")
      const store = path.join(root, "WindowsApps", "app")
      const cases = [
        [checkDirectory(store), Registry.checkDirectory(store), "location"],
        [
          checkDirectory(path.join(file, "child")),
          Registry.checkDirectory(path.join(file, "child")),
          "directory",
        ],
        [
          readFile(path.join(root, "missing")),
          Registry.readFile(path.join(root, "missing")),
          "file",
        ],
      ] as const
      const registryMessages = {
        location: "expected a local absolute directory outside WindowsApps",
        directory: "unsafe registry or plugin directory",
        file: "missing or unsafe registry or plugin file",
      }
      for (const [shared, registry, reason] of cases) {
        const generic = yield* Effect.flip(shared)
        expect(generic._tag).toBe("UnsafePathError")
        expect(generic.reason).toBe(reason)
        expect(generic.message).not.toContain("registry")
        const refusal = yield* Effect.flip(registry)
        expect(refusal._tag).toBe("RegistryError")
        expect(refusal.message).toBe(registryMessages[reason])
      }
      expect(new TextDecoder().decode(yield* readFile(file))).toBe("content")
    }),
  )
})

test("an unsafe macOS data folder is not reported as a registry error", async () => {
  await run(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const home = yield* temporaryRoot
      const data = path.join(home, "Library", "Application Support")
      yield* fs.makeDirectory(data, { recursive: true })
      yield* fs.writeFileString(path.join(data, "chatgpt-mod"), "not a folder")
      const layer = MacLayoutLive.pipe(
        Layer.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({ HOME: home, CODEX_HOME: path.join(home, "codex") }),
          ),
        ),
      )
      const error = yield* Effect.flip(Effect.provide(Layout, layer))
      expect(error._tag).toBe("UnsafePathError")
      expect(error.message).toBe("unsafe directory")
    }),
  )
})

test("an unsafe Windows development path is refused before the task, outside the registry", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dev = `${world.root}/local/chatgpt-mod/dev`
      let runs = 0
      const task = Effect.sync(() => {
        runs += 1
      })
      yield* fs.makeDirectory(dev, { recursive: true })
      yield* fs.writeFileString(`${dev}/.codex`, "not a folder")
      const directory = yield* Effect.flip(task.pipe(withWindowsProfile(true)))
      expect(directory._tag).toBe("UnsafePathError")
      expect(directory.message).toBe("unsafe directory")
      yield* fs.remove(`${dev}/.codex`)
      yield* task.pipe(withWindowsProfile(true))
      expect(runs).toBe(1)
      // The scoped temporary world removes this folder after the test.
      yield* fs.makeDirectory(`${dev}/config.json`)
      const file = yield* Effect.flip(task.pipe(withWindowsProfile(true)))
      expect(file._tag).toBe("UnsafePathError")
      expect(file.message).toBe("Unsafe development path")
      expect(runs).toBe(1)
    }),
  )
})
