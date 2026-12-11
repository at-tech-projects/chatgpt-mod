import type { NativeMenuItem } from "@chatgpt-mod/protocol"
import {
  app,
  BrowserWindow,
  Menu,
  MenuItem,
  type MenuItemConstructorOptions,
  nativeImage,
  type WebContents,
} from "electron"

/**
 * Plugin entries in the menus the main process builds for an app page (docs/adr/0020): the app
 * builds them synchronously in its "context-menu" listener (text selection, links, editable
 * fields) and calls Menu.prototype.popup. Our listener runs first (registered when the contents
 * are created) and opens a window of one dispatch; the wrapped popup appends the entries the page
 * prepared during its own contextmenu DOM event. When the app shows nothing, the entries get a
 * menu of their own.
 */

/** Entries prepared longer ago than this belong to another click. */
const PREPARED_TTL_MS = 2000

interface Prepared {
  readonly items: ReadonlyArray<NativeMenuItem>
  readonly at: number
}

type Select = (contents: WebContents, id: string) => void

const prepared = new WeakMap<WebContents, Prepared>()
let pending: { readonly contents: WebContents; popped: boolean } | null = null
let hooked = false
const stats = { prepared: 0, appended: 0, own: 0, open: 0 }

const opened = () => {
  stats.open += 1
}
const closed = () => {
  stats.open = Math.max(0, stats.open - 1)
}

/** Entries the page prepared for the menu about to open (consumed once). */
export const prepareMenu = (contents: WebContents, items: ReadonlyArray<NativeMenuItem>) => {
  if (items.length > 0) stats.prepared += 1
  prepared.set(contents, { items, at: Date.now() })
}

const take = (contents: WebContents) => {
  const entry = prepared.get(contents)
  prepared.delete(contents)
  return entry === undefined || Date.now() - entry.at > PREPARED_TTL_MS ? [] : entry.items
}

/** PNG data URLs are drawn at twice the menu icon size (16 px). */
const icon = (dataUrl: string | undefined) => {
  if (dataUrl === undefined || !dataUrl.startsWith("data:image/png")) return null
  const image = nativeImage.createEmpty()
  image.addRepresentation({ dataURL: dataUrl, scaleFactor: 2 })
  return image.isEmpty() ? null : image
}

const toTemplate = (
  item: NativeMenuItem,
  click: (id: string) => void,
): MenuItemConstructorOptions => {
  if (item.separator === true) return { type: "separator" }
  const image = icon(item.icon)
  return {
    label: item.label.replaceAll("&", "&&"),
    enabled: item.enabled ?? true,
    ...(image === null ? {} : { icon: image }),
    ...(item.submenu === undefined
      ? {
          click: () => {
            click(item.id)
          },
        }
      : { submenu: item.submenu.map((leaf) => toTemplate(leaf, click)) }),
  }
}

const templateFor = (contents: WebContents, items: ReadonlyArray<NativeMenuItem>, select: Select) =>
  items.map((item) =>
    toTemplate(item, (id) => {
      if (!contents.isDestroyed()) select(contents, id)
    }),
  )

const wrapPopup = (select: Select) => {
  const original: unknown = Reflect.get(Menu.prototype, "popup")
  if (typeof original !== "function") return false
  Reflect.set(Menu.prototype, "popup", function popup(this: Menu, ...args: Array<unknown>) {
    const current = pending
    if (current !== null && !current.popped) {
      current.popped = true
      const items = take(current.contents)
      if (items.length > 0) {
        this.append(new MenuItem({ type: "separator" }))
        stats.appended += 1
        opened()
        this.once("menu-will-close", closed)
      }
      for (const entry of templateFor(current.contents, items, select))
        this.append(new MenuItem(entry))
    }
    Reflect.apply(original, this, args)
  })
  return true
}

/** After the app's listeners: a menu of our own when the app showed none. */
const settle = (contents: WebContents, select: Select) => {
  const current = pending
  pending = null
  if (current === null || current.popped || contents.isDestroyed()) return
  const items = take(contents)
  const window = BrowserWindow.fromWebContents(contents)
  if (items.length === 0 || window === null) return
  current.popped = true
  stats.own += 1
  opened()
  Menu.buildFromTemplate(templateFor(contents, items, select)).popup({ window, callback: closed })
}

const hookContents = (contents: WebContents, select: Select) => {
  contents.on("context-menu", () => {
    if (!contents.getURL().startsWith("app://")) return
    pending = { contents, popped: false }
    setImmediate(() => {
      settle(contents, select)
    })
  })
}

/**
 * Installs the menu hooks before the app creates its windows; false when this Electron build
 * has no Menu.prototype.popup to wrap (entries then never reach main-built menus).
 */
export const installMenuHooks = (select: Select) => {
  if (hooked) return true
  hooked = wrapPopup(select)
  app.on("web-contents-created", (_event, contents) => {
    hookContents(contents, select)
  })
  return hooked
}

export const menuHooked = () => hooked

/** Counters of the menus that got plugin entries (conformance, live checks). */
export const menuStats = () => ({ ...stats })
