import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, FileSystem, Layer, Path } from "effect"

import { MacLayoutLive } from "../src/distributions/macos/layout.ts"
import { WindowsLayoutLive } from "../src/distributions/windows/layout.ts"
import { Layout } from "../src/layout.ts"

const resolveLayout = <E, R>(live: Layer.Layer<Layout, E, R>, values: Record<string, string>) =>
  Effect.provide(
    Layout,
    live.pipe(Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(values)))),
  )

test("both distributions read the build output of this repository by default", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const home = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-layout-" }),
      )
      const dist = path.resolve(import.meta.dir, "..", "..", "..", "dist")
      const windows = yield* resolveLayout(WindowsLayoutLive, {
        LOCALAPPDATA: path.join(home, "local"),
        APPDATA: path.join(home, "roaming"),
        CODEX_HOME: path.join(home, "codex"),
      })
      const mac = yield* resolveLayout(MacLayoutLive, {
        HOME: home,
        CODEX_HOME: path.join(home, "codex"),
      })
      for (const layout of [windows, mac]) {
        expect(layout.distLoaderDir).toBe(path.join(dist, "loader"))
        expect(layout.distPluginsDir).toBe(path.join(dist, "plugins"))
      }
      expect(windows.root).toBe(path.join(home, "local", "chatgpt-mod"))
      expect(mac.root).toBe(path.join(home, "Library", "Application Support", "chatgpt-mod"))
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
})
