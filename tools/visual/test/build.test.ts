import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem } from "effect"

import { buildPage } from "../src/scenarios/build.ts"

const fixture = {
  appVersion: "26.1201.41126",
  capturedAt: "2026-12-11T00:00:00.000Z",
  themes: {
    dark: { colorScheme: "dark", tokens: { "--cgm-text": "#ffffff" } },
    light: { colorScheme: "light", tokens: { "--cgm-text": "#0d0d0d" } },
  },
}

test("the visual page bundles the gallery for the browser with the frozen theme of each scheme", async () => {
  const html = await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-visual-" })
      return yield* fs.readFileString(yield* buildPage(fixture, dir))
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
  expect(html).toContain(':root[data-visual-theme="dark"]{color-scheme:dark;--cgm-text:#ffffff;}')
  expect(html).toContain(':root[data-visual-theme="light"]{color-scheme:light;--cgm-text:#0d0d0d;}')
  const script = html.slice(
    html.indexOf('<script type="module">') + 22,
    html.lastIndexOf("</script>"),
  )
  expect(script).toContain("__visualReady")
  expect(script).not.toContain("</script")
  expect(script).not.toContain("@chatgpt-mod/sdk")
})
