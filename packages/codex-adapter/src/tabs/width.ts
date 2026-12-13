import { Effect, Option, Schema } from "effect"

import { pageStorage } from "./memory.ts"
import type { Ctx } from "./state.ts"

export const INSPECTOR_WIDTH = 336

const decodeWidth = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Int.check(Schema.isGreaterThan(0))),
)

const savedWidth = (storage: Storage | undefined, key: string) => {
  try {
    return Option.getOrNull(decodeWidth(storage?.getItem(key)))
  } catch {
    return null
  }
}

const saveWidth = (storage: Storage | undefined, key: string, value: number) => {
  try {
    storage?.setItem(key, String(value))
  } catch {
    // Keep resizing even if the page denies persistence.
  }
}

const tabKey = (key: string) => `chatgpt-mod:tab-width:${key}`

export const initialTabWidth = (doc: Document, key: string, available: number) => {
  const saved = savedWidth(pageStorage(doc), tabKey(key))
  return Math.max(320, Math.min(saved ?? INSPECTOR_WIDTH, available - 480))
}

/** Codex owns the gesture. Read only the separator immediately before the active plugin pane. */
const trackSplitter = (ctx: Ctx) => {
  const {
    doc,
    profile: { tabs },
  } = ctx
  const view = doc.defaultView
  const spec = tabs.paneWidth
  if (view === null || spec === "stored") return
  let frame = 0
  const finish = (event: PointerEvent | KeyboardEvent) => {
    const grip = event.target
    if (!(grip instanceof Element) || !grip.matches(spec.separator)) return
    if ("key" in event && !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return
    const pane = grip.nextElementSibling?.querySelector(spec.panel)
    const id = pane?.getAttribute(tabs.tabTitle.idAttribute)
    const tab = ctx.state.strip.find((entry) => entry.nativeId === id)
    if (tab === undefined || tab.info.plugin === null || !ctx.panels.get(tab.info.id)) return
    view.cancelAnimationFrame(frame)
    frame = view.requestAnimationFrame(() => {
      const state = ctx.current.get()
      if (state.status !== "ready" || state.value.fullView || state.value.active !== tab.info.id)
        return
      const width = Number(grip.getAttribute("aria-valuenow"))
      if (grip.isConnected && Number.isFinite(width) && width >= 320) {
        saveWidth(pageStorage(doc), tabKey(tab.info.id), Math.round(width))
      }
    })
  }
  doc.addEventListener("pointerup", finish, true)
  doc.addEventListener("keyup", finish, true)
  return () => {
    view.cancelAnimationFrame(frame)
    doc.removeEventListener("pointerup", finish, true)
    doc.removeEventListener("keyup", finish, true)
  }
}

export const rememberTabWidth = (ctx: Ctx) =>
  Effect.acquireRelease(
    Effect.sync(() => trackSplitter(ctx)),
    (stop) => Effect.sync(() => stop?.()),
  )

export const GRIP_STYLE = `
[data-chatgpt-mod-panel] > [role="separator"] {
  position:absolute; inset:12px auto 12px 0; width:12px; z-index:1;
  cursor:ew-resize; touch-action:none; user-select:none; -webkit-app-region:no-drag;
  display:grid; place-items:center;
}
[data-chatgpt-mod-panel] > [role="separator"]::after {
  content:""; width:3px; height:36px; border-radius:3px; background:currentColor; opacity:.35;
}
[data-chatgpt-mod-panel] > [role="separator"]:is(:hover,:focus-visible,:active)::after {
  opacity:1;
}
[data-chatgpt-mod-panel] > [role="separator"]:focus-visible {
  outline:2px solid currentColor; outline-offset:-2px;
}`

const bindDrag = (
  grip: HTMLElement,
  width: () => number,
  set: (value: number, save: boolean) => void,
) => {
  let drag: { id: number; start: number; width: number } | undefined
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || drag !== undefined) return
    grip.setPointerCapture(event.pointerId)
    drag = { id: event.pointerId, start: event.clientX, width: width() }
  })
  grip.addEventListener("pointermove", (event) => {
    if (drag?.id === event.pointerId) set(drag.width + drag.start - event.clientX, false)
  })
  grip.addEventListener("pointerup", (event) => {
    if (drag?.id !== event.pointerId) return
    set(drag.width + drag.start - event.clientX, event.clientX !== drag.start)
    drag = undefined
  })
  const cancel = (event: PointerEvent) => {
    if (drag?.id !== event.pointerId) return
    set(drag.width, false)
    drag = undefined
  }
  grip.addEventListener("pointercancel", cancel)
  grip.addEventListener("lostpointercapture", cancel)
}

const makeGrip = (panel: HTMLElement, title: string) => {
  const grip = panel.ownerDocument.createElement("div")
  grip.tabIndex = 0
  grip.setAttribute("role", "separator")
  grip.setAttribute("aria-label", `Largeur de ${title}`)
  grip.setAttribute("aria-orientation", "vertical")
  grip.setAttribute("aria-controls", panel.id)
  panel.prepend(grip)
  return grip
}

const limits = (doc: Document) => {
  const available = Math.max(
    0,
    (doc.defaultView?.innerWidth ?? doc.documentElement.clientWidth) - 24,
  )
  const min = Math.min(280, available)
  return { min, max: Math.max(min, Math.floor(available / 2)) }
}

const keyWidth = (key: string, current: number, doc: Document) => {
  switch (key) {
    case "ArrowLeft":
      return current + 10
    case "ArrowRight":
      return current - 10
    case "Home":
      return limits(doc).min
    case "End":
      return limits(doc).max
    default:
      return null
  }
}

/** The floating panel has no Codex splitter. Keep its preference across temporary viewport clamps. */
export const resizeSide = (
  panel: HTMLElement,
  key: string,
  title: string,
  initial = INSPECTOR_WIDTH,
) => {
  const doc = panel.ownerDocument
  const view = doc.defaultView
  const storage = pageStorage(doc)
  const name = `chatgpt-mod:side-width:${key}`
  const grip = makeGrip(panel, title)
  let preferred =
    savedWidth(storage, name) ?? (Number.isFinite(initial) ? initial : INSPECTOR_WIDTH)
  let current = preferred
  const set = (value: number, save: boolean) => {
    const { min, max } = limits(doc)
    current = Math.max(min, Math.min(max, Math.round(value)))
    panel.style.width = `${current}px`
    grip.setAttribute("aria-valuemin", String(min))
    grip.setAttribute("aria-valuemax", String(max))
    grip.setAttribute("aria-valuenow", String(current))
    grip.setAttribute("aria-valuetext", `${current} px`)
    if (!save) return
    preferred = current
    saveWidth(storage, name, current)
  }
  bindDrag(grip, () => current, set)
  grip.addEventListener("keydown", (event) => {
    const size = keyWidth(event.key, current, doc)
    if (size === null) return
    event.preventDefault()
    event.stopPropagation()
    set(size, true)
  })
  const refresh = () => {
    set(preferred, false)
  }
  refresh()
  view?.addEventListener("resize", refresh)
  return () => {
    view?.removeEventListener("resize", refresh)
  }
}
