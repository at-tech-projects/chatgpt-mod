import { Effect, FileSystem, Path, Schema } from "effect"

import type { ThemeFixture } from "../snapshot.ts"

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

const bundlePage = (entry: string, development: boolean) =>
  Effect.tryPromise({
    try: () =>
      Bun.build({
        entrypoints: [entry],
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

/** One standalone browser page per entry, reused in both themes. */
export const buildPage = (fixture: ThemeFixture, outDir: string, pluginEntry?: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const script = yield* bundlePage(
      pluginEntry ?? path.join(import.meta.dir, "../page.tsx"),
      pluginEntry !== undefined,
    )
    const html = [
      '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
      `<style>${themeCss(fixture)}\n${BASE}\n${FREEZE}</style>`,
      `<script>${THEME}</script></head><body>`,
      pluginEntry === undefined ? '<div id="root"></div>' : "",
      `<script type="module">${script.replaceAll(/<\/script/giu, "<\\/script")}${READY}</script></body></html>`,
    ].join("")
    yield* fs.makeDirectory(outDir, { recursive: true })
    const file = path.join(outDir, "index.html")
    yield* fs.writeFileString(file, html)
    return file
  })
