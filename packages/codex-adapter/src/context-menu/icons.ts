import { type IconName, icons } from "@chatgpt-mod/ui"
import { Effect } from "effect"

const isIcon = (name: string): name is IconName => Object.hasOwn(icons, name)

const svg = (name: IconName, color: string) =>
  [
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none"',
    `stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">`,
    `<path d="${icons[name]}"/></svg>`,
  ].join(" ")

/** A kit icon as the SVG data URL native menus of the page accept (drawn in the text color). */
export const svgIcon = (name: string | null) =>
  name === null || !isIcon(name)
    ? null
    : `data:image/svg+xml;utf8,${encodeURIComponent(svg(name, "currentColor"))}`

const ICON_PIXELS = 32

/**
 * PNG versions of kit icons for the menus the main process builds (it cannot draw SVG). Drawn
 * on first use: the first menu showing an icon may show it without.
 */
export const makePngIcons = (doc: Document) => {
  const drawn = new Map<string, string | null>()
  const draw = (name: IconName) => {
    const view = doc.defaultView
    if (view === null) return
    drawn.set(name, null)
    const color = view.getComputedStyle(doc.documentElement).color || "#888"
    const image = new view.Image(ICON_PIXELS, ICON_PIXELS)
    image.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg(name, color))}`
    Effect.runFork(
      Effect.tryPromise(() => image.decode()).pipe(
        Effect.flatMap(() =>
          Effect.sync(() => {
            const canvas = doc.createElement("canvas")
            canvas.width = ICON_PIXELS
            canvas.height = ICON_PIXELS
            canvas.getContext("2d")?.drawImage(image, 0, 0, ICON_PIXELS, ICON_PIXELS)
            drawn.set(name, canvas.toDataURL("image/png"))
          }),
        ),
        Effect.ignore,
      ),
    )
  }
  return (name: string | null): string | null => {
    if (name === null || !isIcon(name)) return null
    if (!drawn.has(name)) draw(name)
    return drawn.get(name) ?? null
  }
}
