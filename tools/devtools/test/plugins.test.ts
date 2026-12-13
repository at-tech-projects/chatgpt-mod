import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem } from "effect"

import { pluginWorkspaces } from "../src/plugins/discovery.ts"

test("plugin workspaces cannot share an identifier or escape the registry", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dir = yield* fs.makeTempDirectoryScoped()
      const workspace = (folder: string, id: string) =>
        Effect.gen(function* () {
          const target = `${dir}/plugins/${folder}`
          yield* fs.makeDirectory(target, { recursive: true })
          yield* fs.writeFileString(
            `${target}/package.json`,
            JSON.stringify({
              version: "1.0.0",
              chatgptMod: { id, name: folder, entry: "index.ts" },
            }),
          )
        })
      yield* workspace("a", "demo")
      yield* workspace("b", "demo")
      expect((yield* Effect.flip(pluginWorkspaces(dir)))._tag).toBe("PluginDiscoveryError")
      yield* workspace("b", "../escape")
      expect((yield* Effect.flip(pluginWorkspaces(dir)))._tag).toBe("SchemaError")
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
})
