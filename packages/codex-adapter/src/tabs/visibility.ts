import { Effect } from "effect"

import type { TabsProfile } from "../profiles.ts"
import { SURFACE_ATTRIBUTES } from "../surfaces/attributes.ts"

const islands = (doc: Document) => doc.querySelectorAll<HTMLElement>(`[${SURFACE_ATTRIBUTES.tab}]`)

// The island can retain its full width inside a collapsed, clipping wrapper.
const paneBoxes = (island: HTMLElement, profile: TabsProfile) => {
  const boxes: HTMLElement[] = []
  for (
    let box: HTMLElement | null = island;
    box && !box.matches(profile.layout.selector);
    box = box.parentElement
  ) {
    boxes.push(box)
  }
  return boxes
}

const collapsed = (box: Element) => {
  const style = box.ownerDocument.defaultView?.getComputedStyle(box)
  if (style?.width !== "0px") return false
  const overflow = style.overflowX || style.overflow
  return (
    overflow === "hidden" || overflow === "clip" || overflow === "auto" || overflow === "scroll"
  )
}

export const visibleIsland = (doc: Document, profile: TabsProfile, id: string) =>
  [...islands(doc)].some(
    (element) =>
      element.getAttribute(SURFACE_ATTRIBUTES.tab) === id &&
      element.closest('[hidden],[inert],[aria-hidden="true"]') === null &&
      element.checkVisibility({ visibilityProperty: true }) &&
      (profile.paneWidth !== "native" || !paneBoxes(element, profile).some(collapsed)),
  )

// Watch only the native wrappers, never every style mutation in the document.
// A transition can reach zero after the last attribute mutation.
export const watchPaneSizes = (doc: Document, profile: TabsProfile, changed: () => void) =>
  Effect.gen(function* () {
    const boxes = new Map<Element, boolean>()
    const check = (entries: ReadonlyArray<{ readonly target: Node }>) => {
      let dirty = false
      for (const { target } of entries) {
        if (!(target instanceof Element) || !boxes.has(target)) continue
        const next = collapsed(target)
        if (next !== boxes.get(target)) {
          boxes.set(target, next)
          dirty = true
        }
      }
      if (dirty) changed()
    }
    const resize = new ResizeObserver(check)
    const attributes = new MutationObserver(check)
    const disconnect = () => {
      resize.disconnect()
      attributes.disconnect()
      boxes.clear()
    }
    yield* Effect.addFinalizer(() => Effect.sync(disconnect))
    return () => {
      const next = new Set([...islands(doc)].flatMap((element) => paneBoxes(element, profile)))
      if (next.size === boxes.size && [...next].every((box) => boxes.has(box))) return
      disconnect()
      for (const box of next) {
        boxes.set(box, collapsed(box))
        resize.observe(box)
        attributes.observe(box, { attributeFilter: ["style", "class"] })
      }
    }
  })
