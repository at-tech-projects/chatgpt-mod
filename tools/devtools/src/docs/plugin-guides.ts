import { Effect, FileSystem, Path } from "effect"

import { type PluginWorkspace, pluginWorkspaces } from "../plugins/discovery.ts"
import { DocumentationError } from "./errors.ts"
import { guideFiles } from "./guide-files.ts"
import { pageInfo } from "./guide-pages.ts"

const loadGuide = (root: string, plugin: PluginWorkspace) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = path.join(plugin.dir, "docs")
    const guide = path.relative(root, dir).replaceAll(path.sep, "/")
    const files = yield* guideFiles(dir)
    const pages = [...files]
      .filter((file) => file !== "index.md" && /\.md$/iu.test(file))
      .toSorted()
    pages.unshift("index.md")
    const read = (file: string) =>
      Effect.gen(function* () {
        const source = `${guide}/${file}`
        const text = yield* fs.readFileString(path.join(dir, file))
        if (!text.trim())
          return yield* new DocumentationError({ message: `Empty guide: ${source}` })
        const { title, invalid } = yield* Effect.try({
          try: () => pageInfo(path, file, files, text),
          catch: () => new DocumentationError({ message: `Invalid Markdown or URL: ${source}` }),
        })
        if (invalid !== undefined) {
          return yield* new DocumentationError({
            message: `Invalid local link in ${source}: ${invalid}`,
          })
        }
        const fallback = file === "index.md" ? plugin.name : path.basename(file, path.extname(file))
        return { path: file, title: title || fallback, text }
      })
    return {
      id: plugin.id,
      title: plugin.name,
      path: guide,
      pages: yield* Effect.forEach(pages, read),
    }
  })

/** Portable Markdown sources for the portal. Paths are relative to the repo and to each guide. */
export const loadPluginGuides = (root: string) =>
  Effect.gen(function* () {
    const plugins = yield* pluginWorkspaces(root, ["plugins"])
    return yield* Effect.forEach(
      plugins.toSorted((a, b) => a.id.localeCompare(b.id)),
      (plugin) => loadGuide(root, plugin),
    )
  })
