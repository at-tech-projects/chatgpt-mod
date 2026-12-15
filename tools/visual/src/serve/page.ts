import { Effect, FileSystem, Path, Schema } from "effect"

import { files } from "../platform.ts"
import { bundlePage, pageHtml } from "../scenarios/build.ts"
import { ThemeFixture } from "../snapshot.ts"
import type { Scene } from "./scenes.ts"

/**
 * Page API of a served scene (docs/specs/playwright-components.md). The scene module runs as
 * in the visual suite, then its exported functions become actions a test can call.
 */
const api = (id: string) => `globalThis.__scene = {
  id: ${JSON.stringify(id)},
  theme: document.documentElement.dataset.visualTheme,
  ready: false,
  error: null,
  actions: {},
}
const failScene = (value) => {
  globalThis.__scene.error ??= String(value?.stack ?? value)
}
addEventListener("error", (event) => failScene(event.error ?? event.message))
addEventListener("unhandledrejection", (event) => failScene(event.reason))`

const entryModule = (entry: string) => `import * as scene from ${JSON.stringify(entry)}
for (const [name, value] of Object.entries(scene)) {
  if (typeof value === "function") globalThis.__scene.actions[name] = value
}
`

export const readFixture = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const text = yield* fs.readFileString(path.join(root, "fixtures", files.theme))
    return yield* Schema.decodeEffect(Schema.fromJsonString(ThemeFixture))(text)
  })

/**
 * Bundles the scene behind a generated entry kept in memory next to it, so its imports resolve
 * as in the visual suite. Plugin scenes keep the development build of React, like the suite.
 */
export const scenePage = (fixture: ThemeFixture, scene: Scene) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const wrapper = path.join(path.dirname(scene.entry), "__scene-entry__.ts")
    const script = yield* bundlePage(wrapper, scene.plugin !== null, {
      [wrapper]: entryModule(scene.entry),
    })
    return pageHtml(fixture, script, {
      root: scene.plugin === null,
      head: api(scene.id),
      ready: "\nglobalThis.__scene.ready = true",
    })
  })
