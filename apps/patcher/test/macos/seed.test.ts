import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, FileSystem, Layer, Path } from "effect"

import { seedCodexHome } from "../../src/distributions/macos/automation.ts"
import { MacLayoutLive } from "../../src/distributions/macos/layout.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"

// The macOS distribution only. Creating links on Windows needs extra privileges.
test.skipIf(!isMacOS)(
  "a seed copies only regular files into an empty disposable home and never the shared one",
  async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const base = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-seed-" }),
        )
        const shared = path.join(base, "codex")
        const seed = path.join(base, "seed")
        const home = path.join(base, "automation", "home", ".codex")
        for (const dir of [shared, seed, home]) yield* fs.makeDirectory(dir, { recursive: true })
        yield* fs.writeFileString(path.join(shared, "config.toml"), 'model = "official"')
        yield* fs.writeFileString(path.join(seed, "config.toml"), 'model = "test"')
        yield* fs.writeFileString(path.join(seed, "catalog.json"), "{}")
        yield* fs.writeFileString(path.join(seed, ".DS_Store"), "")
        yield* fs.writeFileString(path.join(seed, "._config.toml"), "")
        yield* fs.writeFileString(path.join(seed, ".codex-global-state.sqlite"), "state")
        const layer = MacLayoutLive.pipe(
          Layer.provide(
            ConfigProvider.layer(ConfigProvider.fromUnknown({ HOME: base, CODEX_HOME: shared })),
          ),
        )
        const run = (folder: string, target: string) =>
          seedCodexHome(folder, target).pipe(
            Effect.provide(layer),
            Effect.match({ onFailure: (error) => error.message, onSuccess: (names) => names }),
          )

        expect(yield* run(shared, home)).toContain("shared with the official app")
        expect(yield* fs.readDirectory(home)).toEqual([])

        yield* fs.symlink(path.join(shared, "config.toml"), path.join(seed, "linked.toml"))
        expect(yield* run(seed, home)).toContain("only contain regular files: linked.toml")
        expect(yield* fs.readDirectory(home)).toEqual([])
        yield* fs.remove(path.join(seed, "linked.toml"))

        expect(yield* run(seed, home)).toEqual([
          ".codex-global-state.sqlite",
          "catalog.json",
          "config.toml",
        ])
        expect(yield* fs.readFileString(path.join(home, "config.toml"))).toBe('model = "test"')
        expect((yield* fs.stat(path.join(home, "config.toml"))).mode & 0o777).toBe(0o600)
        expect(yield* fs.exists(path.join(home, ".DS_Store"))).toBe(false)
        expect(yield* fs.exists(path.join(home, "._config.toml"))).toBe(false)
        expect(yield* fs.readFileString(path.join(shared, "config.toml"))).toBe(
          'model = "official"',
        )

        expect(yield* run(seed, home)).toContain("not empty")
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    )
  },
)
