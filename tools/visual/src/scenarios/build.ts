import { Effect, FileSystem, Path, Schema } from "effect"

import { files as platformFiles } from "../platform.ts"
import { ThemeFixture } from "../snapshot.ts"

class PageBuildError extends Schema.TaggedError<
  PageBuildError,
  { readonly brand: unique symbol }
>()("PageBuildError", { message: Schema.String }) {}

/** Captures must not depend on timing: every animation ends at once, carets are hidden. */
const FREEZE = `*, *::before, *::after {
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  transition: none !important;
  caret-color: transparent !important;
}`

const BASE = `html, body { margin: 0; background: var(--cgm-surface); color: var(--cgm-text); }
body { font-family: var(--cgm-font-sans); font-size: var(--cgm-text-sm); line-height: var(--cgm-leading-sm); }
#root { box-sizing: border-box; width: 960px; padding: 16px; }`

/** The fixture as CSS: one rule per theme, unlayered, so it wins over the kit defaults. */
const themeCss = (fixture: ThemeFixture) =>
  (["dark", "light"] as const)
    .map((theme) => {
      const { colorScheme, tokens } = fixture.themes[theme]
      const declarations = Object.entries(tokens).map(([name, value]) => `${name}:${value};`)
      return `:root[data-visual-theme="${theme}"]{color-scheme:${colorScheme};${declarations.join("")}}`
    })
    .join("\n")

/** The frozen theme of this platform, under `fixtures/` of the visual root. */
export const readFixture = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const text = yield* fs.readFileString(path.join(root, "fixtures", platformFiles.theme))
    return yield* Schema.decodeEffect(Schema.fromJsonString(ThemeFixture))(text)
  })

/** Bundles one entry. `files` adds in-memory modules, such as a generated entry next to a scene. */
export const bundlePage = (
  entry: string,
  development: boolean,
  files?: Readonly<Record<string, string>>,
  plugins: Bun.BunPlugin[] = [],
) =>
  Effect.tryPromise({
    try: () =>
      Bun.build({
        entrypoints: [entry],
        plugins,
        ...(files === undefined ? {} : { files: { ...files } }),
        target: "browser",
        format: "esm",
        minify: !development,
        define: {
          "process.env.NODE_ENV": JSON.stringify(development ? "development" : "production"),
        },
        throw: false,
      }),
    catch: (cause) => new PageBuildError({ message: String(cause) }),
  }).pipe(
    Effect.flatMap((output) => {
      const [artifact] = output.outputs
      return output.success && artifact !== undefined
        ? Effect.promise(() => artifact.text())
        : Effect.fail(new PageBuildError({ message: output.logs.map(String).join("\n") }))
    }),
  )

// A classic script runs before module dependencies. The epilogue shares the entry's top-level await.
const THEME = `document.documentElement.dataset.visualTheme =
  new URLSearchParams(location.search).get("theme") === "light" ? "light" : "dark"`
const READY = `
;await document.fonts.ready
await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
globalThis.__visualReady = true`

export interface PageShell {
  /** Adds the `#root` container the gallery renders into. Plugin scenes mount under body. */
  readonly root: boolean
  /** Classic script run after the theme is chosen and before any module. */
  readonly head?: string
  /** Statements appended after the readiness epilogue, in the same module. */
  readonly ready?: string
}

/** The standalone page around a bundled script: frozen theme, fixed layout, readiness flag. */
export const pageHtml = (fixture: ThemeFixture, script: string, shell: PageShell) =>
  [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    `<style>${themeCss(fixture)}\n${BASE}\n${FREEZE}</style>`,
    `<script>${THEME}</script>`,
    shell.head === undefined ? "" : `<script>${shell.head}</script>`,
    "</head><body>",
    shell.root ? '<div id="root"></div>' : "",
    '<script type="module">',
    `${script.replaceAll(/<\/script/giu, "<\\/script")}${READY}${shell.ready ?? ""}</script></body></html>`,
  ].join("")

export const galleryEntry = Path.Path.pipe(
  Effect.map((path) => path.join(import.meta.dir, "../page.tsx")),
)

/** One standalone browser page per entry, reused in both themes. */
export const buildPage = (fixture: ThemeFixture, outDir: string, pluginEntry?: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const script = yield* bundlePage(
      pluginEntry ?? (yield* galleryEntry),
      pluginEntry !== undefined,
    )
    const html = pageHtml(fixture, script, { root: pluginEntry === undefined })
    yield* fs.makeDirectory(outDir, { recursive: true })
    const file = path.join(outDir, "index.html")
    yield* fs.writeFileString(file, html)
    return file
  })
