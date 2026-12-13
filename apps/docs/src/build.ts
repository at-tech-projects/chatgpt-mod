import { Effect, FileSystem, Path } from "effect"

import { preparePages } from "./content/pages.ts"
import { loadSources, readCatalog, SiteError } from "./content/sources.ts"
import { checkSite, renderSite, type Files } from "./render/site.tsx"

const bundle = (entry: string) =>
  Effect.tryPromise({
    try: async () => {
      const result = await Bun.build({ entrypoints: [entry], target: "browser", minify: true })
      return result.outputs[0]?.text()
    },
    catch: (cause) => new SiteError({ message: `Client bundle: ${String(cause)}` }),
  })

export const generate = (root: string, json?: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const { sources, version } = yield* loadSources(root, json ?? (yield* readCatalog(root)))
    const { pages, assets } = yield* preparePages(root, sources)
    const files = yield* Effect.try({
      try: () => renderSite(pages, version),
      catch: (cause) => new SiteError({ message: `Rendering: ${String(cause)}` }),
    })
    const js = yield* bundle(path.join(import.meta.dir, "client.ts"))
    if (js === undefined) return yield* new SiteError({ message: "Missing client bundle" })
    files.set("/client.js", js)
    files.set("/site.css", yield* fs.readFileString(path.join(import.meta.dir, "site.css")))
    for (const asset of assets) files.set("/" + asset, yield* fs.readFile(path.join(root, asset)))
    yield* checkSite(files, pages)
    return files
  })

export const writeSite = (out: string, files: Files) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(out, { recursive: true })
    if ((yield* fs.lstat(out)).type !== "Directory")
      return yield* new SiteError({ message: `Unsafe output: ${out}` })
    const base = (yield* fs.realPath(out)) + path.sep
    for (const [route, content] of files) {
      const target = path.join(out, route.slice(1) + (route.endsWith("/") ? "index.html" : ""))
      const dir = path.dirname(target)
      yield* fs.makeDirectory(dir, { recursive: true })
      if (
        !((yield* fs.realPath(dir)) + path.sep).startsWith(base) ||
        ((yield* fs.exists(target)) && (yield* fs.lstat(target)).type !== "File")
      )
        return yield* new SiteError({ message: `Unsafe output: ${route}` })
      if (typeof content === "string") yield* fs.writeFileString(target, content)
      else yield* fs.writeFile(target, content)
    }
  })
