import type { Slots } from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import { createElement } from "react"
import { createRoot } from "react-dom/client"

import type { DomWatcher } from "./dom.ts"
import { type AnchorResolver, type BuildProfile, selectProfile } from "./profiles.ts"

interface AnchorHost {
  readonly element: HTMLElement
  readonly place: () => void
  mounts: number
}

const OVERLAY_STYLE =
  "position:fixed;top:0;left:0;width:0;height:0;overflow:visible;z-index:2147483647"

const makeHost = (doc: Document, anchorId: string, resolve: AnchorResolver): AnchorHost => {
  const element = doc.createElement("div")
  element.dataset["chatgptModAnchor"] = anchorId
  if (anchorId === "app.overlay") element.setAttribute("style", OVERLAY_STYLE)
  const place = () => {
    const target = resolve(doc)
    if (target === null) return
    // `before: null` means "anywhere in parent": moving the overlay host to stay last whenever the
    // app appends to <body> would drop its modal dialogs and popovers out of the top layer.
    const inPlace =
      element.parentElement === target.parent &&
      (target.before === null || element.nextSibling === target.before)
    if (!inPlace) target.parent.insertBefore(element, target.before)
  }
  return { element, place, mounts: 0 }
}

/**
 * Slots for a Codex build. Each anchor gets one host element, placed where the build profile
 * says and moved back after React re-renders; every mounted component has its own React root
 * inside it. Anchors unknown to the profile are reported as Unsupported.
 */
export const makeSlots = (doc: Document, profile: BuildProfile, watcher: DomWatcher) =>
  Effect.gen(function* () {
    const hosts = new Map<string, AnchorHost>()
    yield* watcher.subscribe(() => {
      for (const host of hosts.values()) host.place()
    })

    const acquireHost = (anchorId: string, resolve: AnchorResolver) => {
      const host = hosts.get(anchorId) ?? makeHost(doc, anchorId, resolve)
      hosts.set(anchorId, host)
      host.mounts += 1
      host.place()
      return host
    }
    const releaseHost = (anchorId: string, host: AnchorHost) => {
      host.mounts -= 1
      if (host.mounts > 0) return
      host.element.remove()
      hosts.delete(anchorId)
    }

    const mount: Slots["Service"]["mount"] = (anchorId, component) => {
      const resolve = profile.anchors[anchorId]
      if (resolve === undefined) {
        const reason = `anchor ${anchorId} is not supported on Codex ${profile.name}`
        return Effect.logWarning(`[chatgpt-mod] ${reason}`).pipe(
          Effect.as({ _tag: "Unsupported", reason } as const),
        )
      }
      return Effect.acquireRelease(
        Effect.sync(() => {
          const host = acquireHost(anchorId, resolve)
          const container = doc.createElement("div")
          host.element.append(container)
          const root = createRoot(container)
          root.render(createElement(component, {}))
          return { host, container, root }
        }),
        ({ host, container, root }) =>
          Effect.sync(() => {
            root.unmount()
            container.remove()
            releaseHost(anchorId, host)
          }),
      ).pipe(Effect.as({ _tag: "Mounted" } as const))
    }
    return { mount } satisfies Slots["Service"]
  })

export interface AnchorDiagnostic {
  readonly anchor: string
  readonly status: "resolved" | "unresolved" | "unsupported"
}

/** Which anchors resolve right now on this page: the live contract check for a Codex build. */
export const diagnoseAnchors = (
  doc: Document,
  appVersion: string,
  anchorIds: ReadonlyArray<string>,
) => {
  const { profile, exact } = selectProfile(appVersion)
  const anchors = anchorIds.map((anchor): AnchorDiagnostic => {
    const resolve = profile.anchors[anchor]
    if (resolve === undefined) return { anchor, status: "unsupported" }
    return { anchor, status: resolve(doc) === null ? "unresolved" : "resolved" }
  })
  return { appVersion, profile: profile.name, exact, anchors }
}
