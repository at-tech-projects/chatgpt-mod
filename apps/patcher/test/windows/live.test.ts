import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Layer, Path } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { renderBootstrap, withBootstrap } from "../../src/archive/bootstrap.ts"
import { replaceHeaderHash } from "../../src/archive/exe.ts"
import { patchMainEntry } from "../../src/archive/patch-entry.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"
import { StoreApp, StoreAppLive } from "../../src/distributions/windows/store.ts"
import { sha256Hex } from "../../src/hash.ts"

const live = Bun.env["CHATGPT_MOD_LIVE"] === "1"
const platform = StoreAppLive.pipe(Layer.provideMerge(BunServices.layer))

// Opt-in (bun run test:live): read the installed app, patch in memory, write nothing.
test.skipIf(!live || isMacOS)(
  "the installed Codex build can be patched in memory",
  async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const store = yield* (yield* StoreApp).detect
        const app = path.join(store.location, "app")
        const patched = yield* patchMainEntry(
          yield* fs.readFile(path.join(app, "resources", "app.asar")),
          (source) => withBootstrap(source, renderBootstrap("C:/chatgpt-mod/loader.cjs")),
        )
        const exe = yield* replaceHeaderHash(
          yield* fs.readFile(path.join(app, "ChatGPT.exe")),
          patched.originalHeaderHash,
          patched.patchedHeaderHash,
        )
        return { entry: patched.entry, exeSize: exe.length }
      }).pipe(Effect.provide(platform)),
    )
    expect(result.entry).toBe(".vite/build/early-bootstrap.js")
    expect(result.exeSize).toBeGreaterThan(0)
  },
  60_000,
)

// Keep the Store process and user profile out of the session test. Never fall back to PATH.
test.skipIf(Bun.env["npm_lifecycle_event"] !== "test:session-store")(
  "the installed package's CLI passes the session contract on a disposable profile",
  async () => {
    const exit = await Effect.runPromise(
      Effect.gen(function* () {
        const path = yield* Path.Path
        const fs = yield* FileSystem.FileSystem
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const store = yield* (yield* StoreApp).detect
        const source = path.join(store.location, "app", "resources", "codex.exe")
        const dir = yield* fs.makeTempDirectoryScoped({ prefix: "codex-mod-cli-" })
        const file = path.join(dir, "codex.exe")
        yield* fs.copyFile(source, file)
        const hash = (name: string) => fs.readFile(name).pipe(Effect.flatMap(sha256Hex))
        expect(yield* hash(file)).toBe(yield* hash(source))
        yield* Effect.logInfo("Testing Codex Store " + store.version)
        const command = ChildProcess.make("bun", ["run", "test:session-live"], {
          env: { CHATGPT_MOD_SESSION_BINARY: file },
          extendEnv: true,
          stdout: "inherit",
          stderr: "inherit",
        })
        return yield* spawner.exitCode(command)
      }).pipe(Effect.scoped, Effect.provide(platform)),
    )
    expect(Number(exit)).toBe(0)
  },
  120_000,
)
