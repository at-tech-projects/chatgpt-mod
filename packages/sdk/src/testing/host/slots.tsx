import { parseSurfaceTarget } from "@chatgpt-mod/shared"
import { Effect } from "effect"
import { createElement } from "react"
import { createRoot } from "react-dom/client"

import { Anchors, type AnchorProps, type Owner, type Slots } from "../../index.ts"
import { SURFACE_ATTRIBUTES } from "./attributes.ts"

export interface SlotOptions {
  readonly unsupported?: ReadonlyArray<string>
  readonly instances?: Readonly<Record<string, ReadonlyArray<AnchorProps>>>
}

/** Element of one plugin in an anchor host; on the settings page, the plugin's section. */
const ownElement = (anchorId: string, owner: Owner) => {
  if (anchorId !== Anchors.Settings.Section.id) return document.createElement("div")
  const section = document.createElement("section")
  section.setAttribute(SURFACE_ATTRIBUTES.section, owner.id)
  return section
}

/**
 * Anchors rendered into elements of `root`: as in the window, one host per entry of `instances`
 * (one by default), shared by every plugin mounted there, each with its own element inside.
 */
export const elementSlots = (root: HTMLElement, options: SlotOptions): Slots["Service"] => {
  const hosts = new Map<string, HTMLElement>()
  const hostOf = (anchorId: string, index: number) => {
    const key = `${anchorId}#${index}`
    const existing = hosts.get(key)
    if (existing !== undefined) return { key, host: existing }
    const host = document.createElement("div")
    host.setAttribute(SURFACE_ATTRIBUTES.anchor, anchorId)
    root.append(host)
    hosts.set(key, host)
    return { key, host }
  }
  return {
    mount: (anchorId, component, owner) =>
      (options.unsupported ?? []).includes(anchorId)
        ? Effect.succeed({ _tag: "Unsupported", reason: "unsupported in this test" })
        : Effect.acquireRelease(
            Effect.sync(() =>
              (options.instances?.[anchorId] ?? [{}]).map((props, index) => {
                const { key, host } = hostOf(anchorId, index)
                const element = ownElement(anchorId, owner)
                host.append(element)
                const reactRoot = createRoot(element)
                reactRoot.render(createElement(component, props))
                return { key, host, element, reactRoot }
              }),
            ),
            (mounted) =>
              Effect.sync(() => {
                for (const { key, host, element, reactRoot } of mounted) {
                  reactRoot.unmount()
                  element.remove()
                  if (host.childElementCount > 0) continue
                  host.remove()
                  hosts.delete(key)
                }
              }),
          ).pipe(Effect.as({ _tag: "Mounted" } as const)),
  }
}

/** Elements of `root` whose `attribute` is `value`, compared without building a selector. */
const withAttribute = (root: HTMLElement, attribute: string, value: string) =>
  [...root.querySelectorAll<HTMLElement>(`[${attribute}]`)].filter(
    (element) => element.getAttribute(attribute) === value,
  )

/** Same grammar as the window's __chatgptMod.locate, on the test core's elements. */
const locateIn = (root: HTMLElement, target: string): ReadonlyArray<HTMLElement> => {
  const parsed = parseSurfaceTarget(target)
  return parsed === undefined ? [] : withAttribute(root, SURFACE_ATTRIBUTES[parsed.kind], parsed.id)
}

/** Test accessors of what plugins mounted under `root`. */
export const surfaceAccess = (root: HTMLElement) => {
  const anchors = (anchorId: string) => withAttribute(root, SURFACE_ATTRIBUTES.anchor, anchorId)
  return {
    /** Element hosting what is mounted on `anchorId`, or null. */
    anchor: (anchorId: string) => anchors(anchorId)[0] ?? null,
    /** Every instance mounted on `anchorId` (one per entry of `instances`). */
    anchors,
    /** Element of an open panel ("<plugin>/<panel>"), or null. */
    panel: (key: string) => withAttribute(root, SURFACE_ATTRIBUTES.panel, key)[0] ?? null,
    /**
     * Elements matching a surface target ("anchor:<id>", "panel:<plugin>/<panel>",
     * "tab:<plugin>/<tab>", "section:<plugin>"), in document order; [] when the target is
     * invalid or nothing is mounted there.
     */
    locate: (target: string) => locateIn(root, target),
  }
}
