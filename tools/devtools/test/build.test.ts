import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Path } from "effect"

import { buildAll } from "../src/build/build.ts"

const root = Path.Path.pipe(Effect.map((path) => path.resolve(import.meta.dir, "..", "..", "..")))

test("builds the loader, the renderer host and plugin bundles that share the host modules", async () => {
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dist = yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-build-" })
      const plugins = yield* buildAll(yield* root, dist)
      const read = (file: string) => fs.readFileString(`${dist}/${file}`)
      return {
        plugins,
        loader: yield* read("loader/loader.cjs"),
        host: yield* read("loader/renderer-host.js"),
        filter: yield* read("plugins/project-filter/renderer.js"),
        manifest: yield* read("plugins/project-filter/plugin.json"),
      }
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
  expect(result.plugins.filter((id) => !id.startsWith("example-"))).toEqual([
    "project-filter",
    "design-preview",
  ])
  for (const bundle of [result.loader, result.host, result.filter]) {
    expect(bundle).not.toContain("import.meta")
  }
  expect(result.loader).toContain('require("electron")')
  expect(result.filter).toContain('globalThis["__chatgptMod"].modules["react"]')
  expect(result.filter).toContain('globalThis["__chatgptMod"].register(plugin)')
  expect(result.filter).not.toContain("data-sidebar")
  expect(result.filter.length).toBeLessThan(50_000)
  const manifest: unknown = JSON.parse(result.manifest)
  expect(manifest).toEqual({
    id: "project-filter",
    name: "Project filter",
    version: "0.0.0",
    protocol: 1,
  })
}, 60_000)
