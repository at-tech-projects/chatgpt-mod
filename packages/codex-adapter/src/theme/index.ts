import { tokenDefault, tokenNames, tokenProperty } from "@chatgpt-mod/ui"
import { Effect } from "effect"

import { addStyle } from "../page/dom.ts"
import { SURFACE_ATTRIBUTES } from "../surfaces/attributes.ts"
import type { ThemeProfile } from "./profile.ts"

/**
 * Marks an element the core renders for itself (the fidelity samples) that must resolve the kit
 * like an anchor host, without being a plugin surface that __chatgptMod.locate returns.
 */
export const THEMED_ATTRIBUTE = "data-chatgpt-mod-themed"

/**
 * Where the mapping is declared. Codex re-declares its tokens on every [data-theme] element, and
 * anchor hosts may sit in a subtree that overrides them (the sidebar does): declaring there too
 * makes the kit resolve Codex variables in the same context as the surrounding UI.
 */
const SCOPE = `:where(:root, [data-theme], [${SURFACE_ATTRIBUTES.anchor}], [${THEMED_ATTRIBUTE}])`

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
export const installTheme = (doc: Document, theme: ThemeProfile) =>
  Effect.gen(function* () {
    yield* addStyle(doc, themeCss(theme))
    if (theme.kitCss !== undefined) yield* addStyle(doc, theme.kitCss)
    const missing = missingVariables(doc, theme)
    if (missing.length > 0) {
      yield* Effect.logWarning(
        `[chatgpt-mod] theme ${theme.name}: ${missing.length} Codex variable(s) missing, kit defaults used`,
        missing,
      )
    }
    return { profile: theme.name, source: theme.source, missing }
  })
