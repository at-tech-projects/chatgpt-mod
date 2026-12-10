import { expect, test } from "bun:test"

import {
  cssVar,
  defaultThemeCss,
  tokenDefault,
  tokenNames,
  tokenProperty,
  UI_STYLESHEET,
} from "@chatgpt-mod/ui"

test("every --cgm variable used by the stylesheet is a kit token", () => {
  const used = new Set(
    [...UI_STYLESHEET.matchAll(/var\((--cgm-[\w-]+)/gu)].map((match) => match[1]),
  )
  const known = new Set(tokenNames.map(tokenProperty))
  expect([...used].filter((name) => !known.has(name ?? ""))).toEqual([])
})

test("the default theme declares every token, colors adapting to light and dark", () => {
  const css = defaultThemeCss()
  for (const name of tokenNames) expect(css).toContain(`${tokenProperty(name)}:`)
  expect(css.startsWith("@layer cgm-defaults")).toBe(true)
  expect(tokenDefault("text")).toMatch(/^light-dark\(/u)
  expect(tokenDefault("radius-lg")).toBe("10px")
  expect(cssVar("surface")).toBe("var(--cgm-surface)")
})
