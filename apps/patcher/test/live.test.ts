import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Layer, Path } from "effect"

import { renderBootstrap, withBootstrap } from "../src/bootstrap.ts"
import { replaceHeaderHash } from "../src/exe.ts"
import { patchMainEntry } from "../src/patch-entry.ts"
import { StoreApp, StoreAppLive } from "../src/store.ts"

const live = Bun.env["CHATGPT_MOD_LIVE"] === "1"

// Opt-in (bun run test:live): reads the installed Store app, patches in memory, writes nothing.
test.skipIf(!live)(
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
      }).pipe(Effect.provide(StoreAppLive.pipe(Layer.provideMerge(BunServices.layer)))),
    )
    expect(result.entry).toBe(".vite/build/early-bootstrap.js")
    expect(result.exeSize).toBeGreaterThan(0)
  },
  60_000,
)
