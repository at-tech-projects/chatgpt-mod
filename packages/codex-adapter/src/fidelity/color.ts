/** A color as 8-bit sRGB channels and an alpha in [0, 1]. */
export interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

const RGB = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/u

const parseRgb = (css: string): Rgba | undefined => {
  const match = RGB.exec(css.trim())
  if (match === null) return undefined
  const [, r = "0", g = "0", b = "0", alpha = "1"] = match
  const a = alpha.endsWith("%") ? Number(alpha.slice(0, -1)) / 100 : Number(alpha)
  return { r: Number(r), g: Number(g), b: Number(b), a }
}

/**
 * Resolves any CSS color the browser understands (oklab, color-mix results, named colors…) to
 * sRGB by painting one pixel on a canvas; plain rgb()/rgba() are parsed when there is no canvas.
 */
export const colorReader = (doc: Document) => {
  const canvas = doc.createElement("canvas")
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext("2d", { willReadFrequently: true })
  return (css: string): Rgba | undefined => {
    if (context === null) return parseRgb(css)
    if (css === "transparent") return { r: 0, g: 0, b: 0, a: 0 }
    context.clearRect(0, 0, 1, 1)
    context.fillStyle = "rgba(1, 2, 3, 0.5)"
    const sentinel = context.fillStyle
    context.fillStyle = css
    if (context.fillStyle === sentinel && css.replaceAll(" ", "") !== "rgba(1,2,3,0.5)") {
      return parseRgb(css)
    }
    context.fillRect(0, 0, 1, 1)
    const [r = 0, g = 0, b = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data
    return { r, g, b, a: Math.round((alpha / 255) * 100) / 100 }
  }
}

export type ColorReader = ReturnType<typeof colorReader>

export const formatRgba = (color: Rgba) =>
  color.a === 1
    ? `rgb(${color.r}, ${color.g}, ${color.b})`
    : `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a})`

/** Same color within `tolerance` per 8-bit channel (fully transparent colors are all equal). */
export const sameColor = (a: Rgba, b: Rgba, tolerance = 3) =>
  (a.a === 0 && b.a === 0) ||
  (Math.abs(a.r - b.r) <= tolerance &&
    Math.abs(a.g - b.g) <= tolerance &&
    Math.abs(a.b - b.b) <= tolerance &&
    Math.abs(a.a - b.a) <= 0.02)

const COLOR_FUNCTION = /(?:rgba?|hsla?|oklab|oklch|lab|lch|color)\([^()]*\)/gu

/** Colors inside a value (box-shadow…) rewritten as rgb()/rgba() for comparison. */
export const normalizeColors = (value: string, read: ColorReader) =>
  value.replaceAll(COLOR_FUNCTION, (css) => {
    const color = read(css)
    return color === undefined ? css : formatRgba(color)
  })
