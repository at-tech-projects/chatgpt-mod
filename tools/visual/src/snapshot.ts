import { evaluate } from "@chatgpt-mod/cdp"
import { DateTime, Effect, FileSystem, Schema } from "effect"

/**
 * Resolved values of the kit tokens in a running patched copy, per theme. The core maps every
 * `--cgm-*` token onto Codex variables and computed custom properties have those variables
 * substituted: the snapshot is Codex's theme as the kit sees it, frozen.
 */
const READ = `(async () => {
  const html = document.documentElement
  const previous = html.dataset.theme
  const themes = {}
  for (const theme of ["dark", "light"]) {
    html.dataset.theme = theme
    await new Promise((resolve) => setTimeout(resolve, 150))
    const style = getComputedStyle(html)
    const tokens = {}
    for (let index = 0; index < style.length; index += 1) {
      const name = style[index]
      if (name.startsWith("--cgm-")) tokens[name] = style.getPropertyValue(name).trim()
    }
    themes[theme] = { colorScheme: style.colorScheme, tokens }
  }
  if (previous === undefined) delete html.dataset.theme
  else html.dataset.theme = previous
  return { appVersion: globalThis.__chatgptMod?.diagnostics?.().appVersion ?? "unknown", themes }
})()`

const Theme = Schema.Struct({
  colorScheme: Schema.String,
  tokens: Schema.Record(Schema.String, Schema.String),
})
const Themes = Schema.Struct({ dark: Theme, light: Theme })
const Live = Schema.Struct({ appVersion: Schema.String, themes: Themes })

export const ThemeFixture = Schema.Struct({
  appVersion: Schema.String,
  capturedAt: Schema.String,
  themes: Themes,
})
export type ThemeFixture = typeof ThemeFixture.Type

/** Reads the live theme over CDP and writes the fixture file. */
export const snapshotTheme = (port: number, file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const live = yield* Schema.decodeUnknownEffect(Live)(yield* evaluate(port, READ))
    const sorted = (theme: typeof live.themes.dark) => ({
      colorScheme: theme.colorScheme,
      tokens: Object.fromEntries(
        Object.entries(theme.tokens).toSorted(([a], [b]) => a.localeCompare(b)),
      ),
    })
    const fixture: ThemeFixture = {
      appVersion: live.appVersion,
      capturedAt: DateTime.formatIso(yield* DateTime.now),
      themes: { dark: sorted(live.themes.dark), light: sorted(live.themes.light) },
    }
    yield* fs.writeFileString(file, `${JSON.stringify(fixture, null, 2)}\n`)
    const tokens = Object.keys(fixture.themes.dark.tokens).length
    return { file, appVersion: fixture.appVersion, tokens }
  })
