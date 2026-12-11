import { type ColorReader, formatRgba, normalizeColors, sameColor } from "./color.ts"

/** Which computed properties a pair compares, by the kind of element. */
export type PropertySet =
  | "control"
  | "icon-control"
  | "surface"
  | "row"
  | "nav-row"
  | "settings-row"
  | "text"
  | "field"
  | "select"
  | "track"

/** "background" is the painted background: the element's, or its ::before / ::after layer's. */
const PROPERTIES: Readonly<Record<PropertySet, ReadonlyArray<string>>> = {
  control: [
    "height",
    "padding-left",
    "padding-right",
    "border-top-left-radius",
    "font-size",
    "font-weight",
    "color",
    "background",
    "border-top-width",
  ],
  "icon-control": ["width", "height", "border-top-left-radius", "color", "background"],
  surface: [
    "min-width",
    "padding-top",
    "padding-left",
    "border-top-left-radius",
    "background",
    "backdrop-filter",
    "box-shadow",
    "font-size",
    "color",
  ],
  row: [
    "height",
    "padding-top",
    "padding-left",
    "border-top-left-radius",
    "font-size",
    "font-weight",
    "color",
  ],
  "nav-row": ["height", "border-top-left-radius", "font-size", "font-weight", "color"],
  "settings-row": ["padding-top", "padding-bottom", "padding-left", "padding-right"],
  text: ["font-size", "font-weight", "line-height", "color"],
  select: [
    "height",
    "padding-left",
    "padding-right",
    "border-top-left-radius",
    "background",
    "font-size",
    "font-weight",
    "color",
  ],
  field: [
    "height",
    "padding-left",
    "border-top-left-radius",
    "border-top-width",
    "border-top-color",
    "background",
    "font-size",
    "color",
  ],
  track: ["width", "height", "border-top-left-radius", "background"],
}

const COLORS = new Set(["color", "background", "border-top-color"])
const LENGTH_TOLERANCE = 0.5

const painted = (element: Element, read: ColorReader) => {
  const view = element.ownerDocument.defaultView
  if (view === null) return "transparent"
  for (const pseudo of [null, "::before", "::after"]) {
    const background = view.getComputedStyle(element, pseudo).backgroundColor
    const color = read(background)
    if (color !== undefined && color.a > 0) return background
  }
  return "transparent"
}

/** Computed values of a property set on one element. */
export const readProperties = (element: Element, set: PropertySet, read: ColorReader) => {
  const view = element.ownerDocument.defaultView
  const style = view?.getComputedStyle(element)
  return Object.fromEntries(
    PROPERTIES[set].map((name) => [
      name,
      name === "background" ? painted(element, read) : (style?.getPropertyValue(name) ?? ""),
    ]),
  )
}

export interface Difference {
  readonly property: string
  readonly codex: string
  readonly kit: string
}

const px = (value: string) => (/^-?[\d.]+px$/u.test(value) ? Number(value.slice(0, -2)) : undefined)

/** Drops box-shadow layers that paint nothing (Tailwind's transparent ring placeholders). */
const visibleLayers = (value: string) =>
  value
    .split(/,(?![^(]*\))/u)
    .map((layer) => layer.trim())
    .filter((layer) => !/^rgba\(0, 0, 0, 0\)( 0px){4}$/u.test(layer))
    .join(", ")

const differs = (property: string, codex: string, kit: string, read: ColorReader) => {
  if (COLORS.has(property)) {
    const a = read(codex)
    const b = read(kit)
    return a === undefined || b === undefined ? codex !== kit : !sameColor(a, b)
  }
  const a = px(codex)
  const b = px(kit)
  if (a !== undefined && b !== undefined) return Math.abs(a - b) > LENGTH_TOLERANCE
  return visibleLayers(normalizeColors(codex, read)) !== visibleLayers(normalizeColors(kit, read))
}

const shown = (property: string, value: string, read: ColorReader) => {
  if (!COLORS.has(property)) return visibleLayers(normalizeColors(value, read))
  const color = read(value)
  return color === undefined ? value : formatRgba(color)
}

/** Properties whose values differ beyond tolerance (0.5 px, 3/255 per channel). */
export const compare = (
  codex: Readonly<Record<string, string>>,
  kit: Readonly<Record<string, string>>,
  read: ColorReader,
): ReadonlyArray<Difference> =>
  Object.keys(codex).flatMap((property) => {
    const a = codex[property] ?? ""
    const b = kit[property] ?? ""
    return differs(property, a, b, read)
      ? [{ property, codex: shown(property, a, read), kit: shown(property, b, read) }]
      : []
  })
