import { Effect, FileSystem, Path, Schema } from "effect"

import { pluginWorkspaces, type PluginWorkspace } from "./build/workspaces.ts"

export class DocumentationError extends Schema.TaggedError<
  DocumentationError,
  { readonly brand: unique symbol }
>()("DocumentationError", { message: Schema.String }) {}

const guideFiles = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const files = new Set<string>()
    const folders = [""]
    const missing = new DocumentationError({ message: `Missing plugin guide: ${dir}/index.md` })
    if (!(yield* fs.exists(dir)) || (yield* fs.lstat(dir)).type !== "Directory")
      return yield* missing
    // Walk one level at a time so a junction cannot redirect a recursive scan.
    for (const folder of folders) {
      for (const name of yield* fs.readDirectory(path.join(dir, folder))) {
        if (name === "node_modules") continue
        const file = folder === "" ? name : `${folder}/${name}`
        const { type } = yield* fs.lstat(path.join(dir, file))
        if (type === "Directory") folders.push(file)
        else if (type === "File") files.add(file)
        else return yield* new DocumentationError({ message: `Unsafe guide entry: ${dir}/${file}` })
      }
    }
    if (!files.has("index.md")) return yield* missing
    return files
  })

const localLink = (path: Path.Path, page: string, files: ReadonlySet<string>, href: string) => {
  if (/^(?:https?:\/\/|mailto:|#|\?)/iu.test(href)) return true
  const target = decodeURIComponent(href.split(/[?#]/u, 1)[0] ?? "").replaceAll("\\", "/")
  if (target.startsWith("/") || target.includes(":")) return false
  const relative = path.join(path.dirname(page), target).replaceAll(path.sep, "/")
  return files.has(relative) || files.has(path.join(relative, "index.md").replaceAll(path.sep, "/"))
}

// Inspect rendered links (including references and raw HTML) without following any URL.
const pageInfo = (path: Path.Path, page: string, files: ReadonlySet<string>, text: string) => {
  let title = ""
  Bun.markdown.render(text, {
    heading: (label, { level }) => {
      if (level === 1 && title === "") title = label.trim()
      return label
    },
  })
  let invalid: string | undefined
  new HTMLRewriter()
    .on("[href], [src]", {
      element(element) {
        for (const attribute of ["href", "src"]) {
          const value = element.getAttribute(attribute)
          if (value !== null && !localLink(path, page, files, value.trim())) invalid ??= value
        }
      },
    })
    .transform(Bun.markdown.html(text))
  return { title, invalid }
}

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
