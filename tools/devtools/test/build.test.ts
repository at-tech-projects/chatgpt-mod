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
        registry: yield* read("registry.json"),
        loader: yield* read("loader/loader.cjs"),
        host: yield* read("loader/renderer-host.js"),
        preview: yield* read("plugins/design-preview/renderer.js"),
        badges: yield* read("plugins/example-project-badges/renderer.js"),
        manifest: yield* read("plugins/example-project-badges/plugin.json"),
      }
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
  expect(result.plugins).toContain("example-project-badges")
  expect(result.plugins).toContain("design-preview")
  expect(result.registry).toMatch(/"id": "orchestrator",\s*"version": "[^"]+",\s*"bundled": true/u)
  expect(result.loader).toContain("example-project-badges")
  expect(result.loader).toContain("design-preview")
  for (const bundle of [result.loader, result.host, result.badges]) {
    expect(bundle).not.toContain("import.meta")
  }
  expect(result.loader).toContain('require("electron")')
  expect(result.preview).toContain('globalThis["__chatgptMod"].modules["react"]')
  expect(result.badges).toContain('globalThis["__chatgptMod"].modules["react/jsx-runtime"]')
  expect(result.badges).toContain('globalThis["__chatgptMod"].register(plugin)')
  expect(result.badges).not.toContain("data-sidebar")
  expect(result.badges.length).toBeLessThan(50_000)
  const manifest: unknown = JSON.parse(result.manifest)
  expect(manifest).toEqual({
    id: "example-project-badges",
    name: "Example: project badges",
    version: "0.0.0",
    protocol: 1,
  })
}, 60_000)
