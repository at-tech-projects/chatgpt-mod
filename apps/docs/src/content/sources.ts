import { Effect, FileSystem, Path, Schema, Stream } from "effect"
import { ChildProcess } from "effect/process"

export class SiteError extends Schema.TaggedError<SiteError, { readonly brand: unique symbol }>()(
  "SiteError",
  { message: Schema.String },
) {}

const pluginId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u))
const relative = Schema.String.check(
  Schema.isPattern(/^(?:[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.md$/iu),
)
const guide = Schema.Struct({
  id: pluginId,
  title: Schema.NonEmptyString,
  path: Schema.String.check(Schema.isPattern(/^plugins\/[\w-][\w.-]*\/docs$/u)),
  pages: Schema.Array(
    Schema.Struct({ path: relative, title: Schema.NonEmptyString, text: Schema.NonEmptyString }),
  ),
})
const catalog = Schema.fromJsonString(Schema.Array(guide))
const version = Schema.fromJsonString(Schema.Struct({ version: Schema.NonEmptyString }))

export const readCatalog = (root: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const child = yield* ChildProcess.make("bun", ["--no-install", "run", "docs:catalog"], {
        cwd: root,
        stdin: "ignore",
        stderr: "inherit",
      })
      const json = yield* child.stdout.pipe(Stream.decodeText, Stream.mkString)
      if ((yield* child.exitCode) !== 0)
        return yield* new SiteError({ message: "bun run docs:catalog failed" })
      return json
    }),
  )

export interface Source {
  readonly path: string
  /** Public Markdown export, relative to the site root. */
  readonly published: string
  readonly route: string
  readonly text: string
  readonly section: "SDK" | "Plugins" | "Architecture"
  readonly plugin?: string
  readonly pluginId?: string
  readonly guide?: string
  readonly label?: string
}

const route = (base: string, file: string) => {
  const part = file.replace(/\.md$/iu, "").replace(/(?:^|\/)index$/u, "")
  return part === "" ? base : `${base}${part}/`
}

// Spec routes have always been flat under /sdk/: a subfolder groups files without
// changing their address, so specs/a/b.md publishes as specs/a-b.md and specs/a/index.md as specs/a.md.
const flatten = (file: string) => file.replace(/\/index\.md$/iu, ".md").replaceAll("/", "-")

const references = (root: string, group: string, prefix: string, flat = false) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const dir = path.join(root, "docs", group)
    if (group === "sdk" && !(yield* fs.exists(dir))) return []
    const docs: Source[] = []
    const queue = [""]
    for (const folder of queue) {
      for (const name of (yield* fs.readDirectory(path.join(dir, folder))).toSorted()) {
        if (name === "node_modules") continue
        const file = folder + name
        const target = path.join(dir, file)
        const kind = (yield* fs.lstat(target)).type
        if (kind === "Directory") queue.push(`${file}/`)
        if (kind !== "File" || !/\.md$/iu.test(file)) continue
        yield* Schema.decodeEffect(relative)(file)
        const published = flat ? flatten(file) : file
        docs.push({
          path: `docs/${group}/${file}`,
          published: `docs/${group}/${published}`,
          route: route(prefix, published),
          section: group === "adr" ? "Architecture" : "SDK",
          text: yield* fs.readFileString(target),
        })
      }
    }
    return docs
  })

export const loadSources = (root: string, json: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const sdk = yield* Schema.decodeEffect(version)(
      yield* fs.readFileString(path.join(root, "packages/sdk/package.json")),
    )
    const guides = yield* Schema.decodeEffect(catalog)(json)
    const sources: Source[] = [
      ...(yield* references(root, "specs", "/sdk/", true)),
      ...(yield* references(root, "sdk", "/sdk/reference/")),
      ...(yield* references(root, "adr", "/architecture/")),
      {
        path: "docs/roadmap.md",
        published: "docs/roadmap.md",
        route: "/roadmap/",
        section: "SDK",
        text: yield* fs.readFileString(path.join(root, "docs/roadmap.md")),
      },
    ]
    for (const item of guides) {
      if (!item.pages.some((page) => page.path === "index.md"))
        return yield* new SiteError({ message: `Invalid guide: ${item.id}` })
      for (const page of item.pages) {
        sources.push({
          path: `${item.path}/${page.path}`,
          published: `${item.path}/${page.path}`,
          route: route(`/plugins/${item.id}/`, page.path),
          section: "Plugins",
          plugin: item.title,
          pluginId: item.id,
          guide: item.path,
          label: page.title,
          text: page.text,
        })
      }
    }
    return { version: sdk.version, sources }
  })
