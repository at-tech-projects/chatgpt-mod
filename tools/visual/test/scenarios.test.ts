import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Path } from "effect"

import { selectScenarios } from "../src/scenarios/scenarios.ts"

const repository = (entries: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const repo = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-visual-" }),
    )
    for (const entry of entries) {
      const file = path.join(repo, entry)
      yield* fs.makeDirectory(path.dirname(file), { recursive: true })
      yield* fs.writeFileString(file, "")
    }
    return repo
  })

test("discovers both layouts for official and example plugins in the original scenario order", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const entries = [
        ["plugin-alpha-a", "alpha", "plugins/alpha/test/visual/a.visual.ts"],
        ["plugin-alpha-z", "alpha", "plugins/alpha/test/z.visual.ts"],
        ["plugin-demo-a", "demo", "plugins/examples/demo/test/a.visual.ts"],
        ["plugin-demo-z", "demo", "plugins/examples/demo/test/visual/z.visual.ts"],
      ] as const
      const repo = yield* repository([
        ...entries.map(([, , entry]) => entry).toReversed(),
        "plugins/alpha/test/visual/deeper/ignored.visual.ts",
        "plugins/examples/demo/test/other/ignored.visual.ts",
        "plugins/alpha/test/visual/ignored.ts",
      ])
      yield* fs.makeDirectory(path.join(repo, "plugins/alpha/test/folder.visual.ts"))

      const selected = yield* selectScenarios(repo, "plugin-")
      expect(selected).toEqual(
        entries.flatMap(([name, folder, entry]) =>
          (["dark", "light"] as const).map((theme) => ({
            name: `${name}-${theme}`,
            theme,
            plugin: { name, entry: path.join(repo, entry), folder },
          })),
        ),
      )
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ))

test("rejects duplicate names across layouts and plugin families regardless of case", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const repo = yield* repository([
        "plugins/alpha/test/scene.visual.ts",
        "plugins/examples/alpha/test/visual/Scene.visual.ts",
      ])
      const error = yield* Effect.flip(selectScenarios(repo, "plugin-"))
      expect(error).toMatchObject({
        _tag: "VisualRegression",
        message: "duplicate visual scenario: plugin-alpha-Scene",
      })
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ))

// Windows can require additional privileges to create symbolic links.
test.skipIf(navigator.platform.startsWith("Win"))("rejects a linked visual entry", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const target = "plugins/alpha/test/visual/target.ts"
      const linked = "plugins/alpha/test/visual/linked.visual.ts"
      const repo = yield* repository([target])
      yield* fs.symlink(path.join(repo, target), path.join(repo, linked))
      const error = yield* Effect.flip(selectScenarios(repo, "plugin-"))
      expect(error).toMatchObject({
        _tag: "VisualRegression",
        message: `linked visual entry: ${linked}`,
      })
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ),
)
