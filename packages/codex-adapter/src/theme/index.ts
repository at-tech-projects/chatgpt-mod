import { tokenDefault, tokenNames, tokenProperty } from "@chatgpt-mod/ui"
import { Effect } from "effect"

import { addStyle } from "../page/dom.ts"
import { codex26_1209 } from "../profiles/26-1209/index.ts"
import { codex26_1201Theme } from "./codex-26.1201.ts"
import type { ThemeProfile } from "./profile.ts"

/** Newest first: an unknown build uses the first profile. */
const THEMES: ReadonlyArray<ThemeProfile> = [codex26_1201Theme]

const selectTheme = (appVersion: string) =>
  THEMES.find((theme) => theme.matches(appVersion)) ?? codex26_1201Theme

/**
 * Where the mapping is declared. Codex re-declares its tokens on every [data-theme] element, and
 * anchor hosts may sit in a subtree that overrides them (the sidebar does): declaring there too
 * makes the kit resolve Codex variables in the same context as the surrounding UI.
 */
const SCOPE = ":where(:root, [data-theme], [data-chatgpt-mod-anchor])"

/** In this build only the search input uses the sidebar text color. The tooltip has no ring. */
const KIT_26_1209 = `
.cgm-input.cgm-search { color: inherit; }
.cgm-search > .cgm-input__control { color: var(--cgm-text); }
.cgm-popover.cgm-tooltip { box-shadow: var(--cgm-shadow-tooltip); }
`

/** The profile as a stylesheet; Codex variables fall back to the kit default when missing. */
const themeCss = (theme: ThemeProfile) => {
  const declarations = tokenNames.flatMap((name) => {
    const value = theme.tokens[name]
    if (value === undefined) return []
    const css = value.startsWith("--") ? `var(${value}, ${tokenDefault(name)})` : value
    return [`${tokenProperty(name)}:${css};`]
  })
  return `${SCOPE}{${declarations.join("")}}`
}

/** Codex custom properties named by the profile that the page does not define. */
const missingVariables = (doc: Document, theme: ThemeProfile) => {
  const view = doc.defaultView
  if (view === null) return []
  const root = view.getComputedStyle(doc.documentElement)
  return Object.values(theme.tokens).filter(
    (value) => value.startsWith("--") && root.getPropertyValue(value).trim() === "",
  )
}

/**
 * Installs the theme profile for this build until the scope closes. Variables the build lacks
 * degrade to the kit defaults; they are reported once as a diagnostic.
 */
export const installTheme = (doc: Document, appVersion: string) =>
  Effect.gen(function* () {
    const theme = selectTheme(appVersion)
    yield* addStyle(doc, themeCss(theme))
    if (codex26_1209.matches(appVersion)) yield* addStyle(doc, KIT_26_1209)
    const missing = missingVariables(doc, theme)
    if (missing.length > 0) {
      yield* Effect.logWarning(
        `[chatgpt-mod] theme ${theme.name}: ${missing.length} Codex variable(s) missing, kit defaults used`,
        missing,
      )
    }
    return { profile: theme.name, source: theme.source, missing }
  })
