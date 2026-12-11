import type { IconGlyph } from "@chatgpt-mod/ui"

import { fiberOf } from "./fiber.ts"
import type { CodexReact } from "./modules.ts"
import { keysOf, prop } from "./reflect.ts"

/** A single-color glyph made of paths only, or undefined (multicolor, images, shapes). */
const glyphOf = (svg: SVGElement): IconGlyph | undefined => {
  const shapes = [...svg.querySelectorAll("*")]
  const paths = shapes.filter((shape) => shape.tagName.toLowerCase() === "path")
  if (paths.length === 0 || paths.length !== shapes.length) return undefined
  const colored = paths.some((path) => {
    const fill = path.getAttribute("fill")
    return fill !== null && fill !== "currentColor"
  })
  if (colored) return undefined
  return {
    paths: paths.flatMap((path) => path.getAttribute("d") ?? []),
    viewBox: svg.getAttribute("viewBox") ?? "0 0 20 20",
    filled: true,
    fillRule: paths.some((path) => path.getAttribute("fill-rule") === "evenodd")
      ? "evenodd"
      : "nonzero",
  }
}

/** Name of the icon an <svg> was rendered for (the icon component passes its "preset"). */
const presetName = (svg: Element) => {
  const name = prop(prop(prop(prop(fiberOf(svg), "return"), "memoizedProps"), "preset"), "name")
  return typeof name === "string" ? name : undefined
}

const MIN_ICONS = 100

const functionsOf = (library: unknown) =>
  keysOf(library)
    .map((key) => prop(library, key))
    .filter((icon) => typeof icon === "function")

/** An icon component of the library passes its "preset" and "svgProps" to the renderer. */
const looksLikeIcons = (functions: ReadonlyArray<unknown>) =>
  functions.length >= MIN_ICONS && String(functions[0]).includes("svgProps")

/**
 * Icon components of the app: the module named by the profile, or, when the build renumbered
 * it, the first module that looks like the library (hundreds of icon components).
 */
const iconComponents = (codex: CodexReact, hint: string) => {
  const hinted = functionsOf(codex.modules.exports(hint))
  if (looksLikeIcons(hinted)) return hinted
  for (const id of codex.modules.ids()) {
    const functions = functionsOf(codex.modules.exports(id))
    if (looksLikeIcons(functions)) return functions
  }
  return []
}

/**
 * Glyphs of the app's icon library, by kit icon name: every icon component of the library module
 * is rendered once with the app's React into a detached element, and each kit name takes the path
 * data of its mapped icon. Nothing is copied into this repository; names the build lacks are
 * left out and keep the kit glyph.
 */
export const codexGlyphs = (
  doc: Document,
  codex: CodexReact,
  module: string,
  names: Readonly<Record<string, string>>,
): Readonly<Record<string, IconGlyph>> => {
  const icons = iconComponents(codex, module)
  if (icons.length === 0) return {}
  const container = doc.createElement("div")
  const root = codex.createRoot(container)
  const byName = new Map<string, IconGlyph>()
  try {
    codex.flushSync(() => {
      root.render(
        codex.element("div", null, ...icons.map((icon, key) => codex.element(icon, { key }))),
      )
    })
    for (const svg of container.querySelectorAll("svg")) {
      const name = presetName(svg)
      const glyph = glyphOf(svg)
      if (name !== undefined && glyph !== undefined) byName.set(name, glyph)
    }
  } finally {
    root.unmount()
  }
  return Object.fromEntries(
    Object.entries(names).flatMap(([kit, codexName]) => {
      const glyph = byName.get(codexName)
      return glyph === undefined ? [] : [[kit, glyph]]
    }),
  )
}
