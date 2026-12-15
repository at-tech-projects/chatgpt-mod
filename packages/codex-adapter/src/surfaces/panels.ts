import type { PanelPlacement, Panels, RegisteredPanel, Support } from "@chatgpt-mod/sdk"
import { writable } from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import { createElement } from "react"
import { createRoot, type Root } from "react-dom/client"

import { addStyle } from "../page/dom.ts"
import { GRIP_STYLE, resizeSide } from "../tabs/width.ts"
import type { CoreBridge } from "../traffic/channel.ts"
import { SURFACE_ATTRIBUTES } from "./attributes.ts"
import { panelKey as keyOf, type PanelRegistry } from "./panel-registry.ts"

const SIDE_STYLE = [
  "position:fixed;top:48px;right:12px;bottom:12px;box-sizing:border-box;max-width:calc(100vw - 24px)",
  "z-index:2147483646;display:flex;flex-direction:column;overflow:hidden",
  "background:var(--color-surface-elevated,Canvas);color:var(--color-text,CanvasText)",
  "border:1px solid var(--color-border,GrayText);border-radius:16px",
  "box-shadow:0 16px 48px rgb(0 0 0 / 35%)",
].join(";")
const WINDOW_STYLE = [
  "position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;overflow:hidden",
  "background:var(--color-surface,Canvas);color:var(--color-text,CanvasText)",
].join(";")
const HEADER_STYLE =
  "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-bottom:1px solid var(--color-border,GrayText);font-weight:600"
const BODY_STYLE = "flex:1;min-height:0;overflow:auto"

interface Shown {
  readonly element: HTMLElement
  readonly root: Root
  readonly stopResize: (() => void) | undefined
}

const build = (
  doc: Document,
  panel: RegisteredPanel,
  placement: "side" | "window",
  close: () => void,
) => {
  const element = doc.createElement("aside")
  const key = keyOf(panel.owner.id, panel.id)
  element.setAttribute(SURFACE_ATTRIBUTES.panel, key)
  element.setAttribute("aria-label", panel.title)
  element.setAttribute("style", placement === "side" ? SIDE_STYLE : WINDOW_STYLE)
  const body = doc.createElement("div")
  body.setAttribute("style", BODY_STYLE)
  let stopResize: (() => void) | undefined
  if (placement === "side") {
    element.id = `chatgpt-mod-panel-${key}`
    stopResize = resizeSide(element, key, panel.title, panel.width)
    const header = doc.createElement("header")
    header.setAttribute("style", HEADER_STYLE)
    const title = doc.createElement("span")
    title.textContent = panel.title
    const button = doc.createElement("button")
    button.type = "button"
    button.textContent = "×"
    button.setAttribute("aria-label", `Fermer ${panel.title}`)
    button.setAttribute(
      "style",
      "font:inherit;font-size:18px;line-height:1;background:none;border:0;color:inherit;cursor:pointer",
    )
    button.addEventListener("click", close)
    header.append(title, button)
    element.append(header)
  }
  element.append(body)
  doc.body.append(element)
  const root = createRoot(body)
  root.render(createElement(panel.component, {}))
  return { element, root, stopResize }
}

/** Panels shown in this window, and the "<plugin>/<panel>" keys of the open side panels. */
const makeShown = (doc: Document) => {
  const shown = new Map<string, Shown>()
  const opened = writable<ReadonlyArray<string>>([])
  const hide = (key: string) => {
    const entry = shown.get(key)
    entry?.stopResize?.()
    entry?.root.unmount()
    entry?.element.remove()
    shown.delete(key)
    opened.set(opened.get().filter((open) => open !== key))
  }
  const show = (key: string, panel: RegisteredPanel, placement: "side" | "window") => {
    if (shown.has(key)) return
    shown.set(
      key,
      build(doc, panel, placement, () => {
        hide(key)
      }),
    )
    if (placement === "side") opened.set([...opened.get(), key])
    else doc.title = panel.title
  }
  const hideAll = () => {
    for (const key of shown.keys()) hide(key)
  }
  return { opened, show, hide, hideAll }
}

const SUPPORTED = { _tag: "Supported" } as const
const unsupported = (reason: string): Support => ({ _tag: "Unsupported", reason })

/** Asks the main process for a new app window showing the panel. */
const openWindow = (bridge: CoreBridge | undefined, plugin: string, panel: RegisteredPanel) => {
  if (bridge === undefined)
    return Effect.succeed(unsupported("the chatgpt-mod preload is not loaded"))
  const request = {
    plugin,
    panel: panel.id,
    title: panel.title,
    ...(panel.width === undefined ? {} : { width: panel.width }),
    ...(panel.height === undefined ? {} : { height: panel.height }),
  }
  return Effect.tryPromise(() => bridge.invoke(bridge.channels.windowOpen, request)).pipe(
    Effect.as(SUPPORTED),
    Effect.catch((error) => Effect.succeed(unsupported(String(error.cause)))),
  )
}

/**
 * Plugin panels: "side" panels float over the right of this window; "window" panels open a new
 * app window (through the bridge) whose core renders the panel full size, `windowPanel` being
 * the panel that window was opened for; "tab" panels go to the app's tab strip (`openTab`).
 */
export const makePanels = (
  doc: Document,
  bridge: CoreBridge | undefined,
  windowPanel: string | null,
  registry: PanelRegistry,
  openTab: (plugin: string, panel: string) => Effect.Effect<Support>,
) =>
  Effect.gen(function* () {
    const { opened, show, hide, hideAll } = makeShown(doc)
    yield* addStyle(doc, GRIP_STYLE)
    yield* Effect.addFinalizer(() => Effect.sync(hideAll))
    const register = (panel: RegisteredPanel) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const key = keyOf(panel.owner.id, panel.id)
          registry.add(key, panel)
          if (windowPanel === key) show(key, panel, "window")
          return key
        }),
        (key) =>
          Effect.sync(() => {
            registry.remove(key)
            hide(key)
          }),
      ).pipe(Effect.asVoid)
    const open = (
      plugin: string,
      id: string,
      placement: PanelPlacement,
    ): Effect.Effect<Support> => {
      const key = keyOf(plugin, id)
      const panel = registry.get(key)
      if (panel === undefined) return Effect.succeed(unsupported(`panel ${key} is not registered`))
      if (placement === "tab") return openTab(plugin, id)
      if (placement === "window") return openWindow(bridge, plugin, panel)
      return Effect.sync(() => {
        show(key, panel, "side")
      }).pipe(Effect.as(SUPPORTED))
    }
    return {
      register,
      open,
      close: (plugin, id) =>
        Effect.sync(() => {
          hide(keyOf(plugin, id))
        }),
      opened,
    } satisfies Panels["Service"]
  })
