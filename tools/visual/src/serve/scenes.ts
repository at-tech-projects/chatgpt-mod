import { GALLERY_TAB_IDS } from "@chatgpt-mod/preview/gallery"
import { Effect, FileSystem, Path } from "effect"

import { galleryEntry } from "../scenarios/build.ts"
import { selectScenarios } from "../scenarios/scenarios.ts"

const SCENE_THEMES = ["dark", "light"] as const

/** One page the scene server can render, in every theme of SCENE_THEMES. */
export interface Scene {
  /** `gallery/<tab>` for the kit, `<plugin folder>/<file name>` for a plugin scene. */
  readonly id: string
  readonly title: string
  /** Plugin folder, or null for the kit gallery. */
  readonly plugin: string | null
  readonly entry: string
  /** Gallery tab passed to the page in its query string. */
  readonly tab?: string
}

/** Public part of a scene, served as /scenes.json and printed by the `scenes` command. */
export const sceneIndex = (scenes: ReadonlyArray<Scene>) =>
  scenes.map(({ id, title, plugin }) => ({ id, title, plugin, themes: SCENE_THEMES }))

/**
 * The gallery tabs, then the plugin scenes found by the visual suite (same patterns, same
 * order, same safety checks). The open-state variants of the gallery are interactions there.
 * Ids do not depend on the form of `repo`, since the suite returns real paths.
 */
export const listScenes = (repo: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const root = yield* (yield* FileSystem.FileSystem).realPath(repo)
    const gallery = yield* galleryEntry
    const scenes: Array<Scene> = GALLERY_TAB_IDS.map((tab) => ({
      id: `gallery/${tab}`,
      title: `Galerie du kit, ${tab}`,
      plugin: null,
      entry: gallery,
      tab,
    }))
    const seen = new Set<string>()
    for (const scenario of yield* selectScenarios(root)) {
      if (scenario.plugin === undefined || seen.has(scenario.plugin.entry)) continue
      seen.add(scenario.plugin.entry)
      const parts = path.relative(root, scenario.plugin.entry).split(path.sep)
      const plugin = (parts[1] === "examples" ? parts[2] : parts[1]) ?? "plugin"
      const name = path.basename(scenario.plugin.entry, ".visual.ts")
      scenes.push({
        id: `${plugin}/${name}`,
        title: `${plugin}, ${name}`,
        plugin,
        entry: scenario.plugin.entry,
      })
    }
    return scenes
  })
