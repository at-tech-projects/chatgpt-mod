import type { AnchorProps, Owner, Slots } from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import type { ComponentType } from "react"
import { createElement } from "react"
import { createRoot, type Root } from "react-dom/client"

import type { DomWatcher } from "./dom.ts"
import {
  type AnchorResolver,
  type AnchorTarget,
  type BuildProfile,
  selectProfile,
} from "./profiles.ts"

/** Anchors whose components are framed as a titled section (settings page). */
const FRAMED = new Set(["settings.section"])

interface Mount {
  readonly component: ComponentType<AnchorProps>
  readonly owner: Owner
  /** One React root per anchor instance, by instance key. */
  readonly roots: Map<string, { readonly element: HTMLElement; readonly root: Root; props: string }>
}

interface AnchorState {
  readonly resolve: AnchorResolver
  /** Host element of each instance, by instance key. */
  readonly hosts: Map<string, HTMLElement>
  readonly mounts: Set<Mount>
}

const placeHost = (host: HTMLElement, target: AnchorTarget) => {
  // `before: null` means "anywhere in parent": moving the overlay host to stay last whenever the
  // app appends to <body> would drop its modal dialogs and popovers out of the top layer.
  const inPlace =
    host.parentElement === target.parent &&
    (target.before === null || host.nextSibling === target.before)
  if (!inPlace) target.parent.insertBefore(host, target.before)
}

const frame = (doc: Document, owner: Owner) => {
  const section = doc.createElement("section")
  section.dataset["chatgptModSection"] = owner.id
  const title = doc.createElement("h2")
  title.textContent = owner.name
  title.setAttribute("style", "font-weight:600;margin:0 0 8px")
  const body = doc.createElement("div")
  body.setAttribute("style", "border:1px solid var(--color-border);border-radius:12px")
  section.append(title, body)
  return { element: section, container: body }
}

const renderInto = (
  doc: Document,
  anchorId: string,
  host: HTMLElement,
  mount: Mount,
  target: AnchorTarget,
) => {
  const props = JSON.stringify(target.props)
  const existing = mount.roots.get(target.key)
  if (existing !== undefined) {
    if (existing.props !== props) existing.root.render(createElement(mount.component, target.props))
    existing.props = props
    if (existing.element.parentElement !== host) host.append(existing.element)
    return
  }
  const framed = FRAMED.has(anchorId) ? frame(doc, mount.owner) : null
  const element = framed?.element ?? doc.createElement("div")
  if (framed === null) element.setAttribute("style", "display:contents")
  host.append(element)
  const root = createRoot(framed?.container ?? element)
  root.render(createElement(mount.component, target.props))
  mount.roots.set(target.key, { element, root, props })
}

const dropInstance = (state: AnchorState, key: string) => {
  for (const mount of state.mounts) {
    const instance = mount.roots.get(key)
    instance?.root.unmount()
    instance?.element.remove()
    mount.roots.delete(key)
  }
  state.hosts.get(key)?.remove()
  state.hosts.delete(key)
}

/** Brings the instances of one anchor in line with the page: add, move back, remove. */
const sync = (doc: Document, profile: BuildProfile, anchorId: string, state: AnchorState) => {
  const targets = state.mounts.size === 0 ? [] : state.resolve(doc)
  const keys = new Set(targets.map((target) => target.key))
  for (const key of state.hosts.keys()) if (!keys.has(key)) dropInstance(state, key)
  for (const target of targets) {
    const host = state.hosts.get(target.key) ?? doc.createElement("div")
    if (!state.hosts.has(target.key)) {
      host.dataset["chatgptModAnchor"] = anchorId
      host.setAttribute("style", profile.hostStyles[anchorId] ?? "")
      state.hosts.set(target.key, host)
    }
    placeHost(host, target)
    for (const mount of state.mounts) renderInto(doc, anchorId, host, mount, target)
  }
}

/**
 * Slots for a Codex build. Each anchor instance (one per project row, per message…) gets a host
 * element placed where the profile says and moved back after React re-renders; every mounted
 * component has its own React root in each instance. Unknown anchors are Unsupported.
 */
export const makeSlots = (doc: Document, profile: BuildProfile, watcher: DomWatcher) =>
  Effect.gen(function* () {
    const anchors = new Map<string, AnchorState>()
    const refresh = () => {
      for (const [anchorId, state] of anchors) sync(doc, profile, anchorId, state)
    }
    yield* watcher.subscribe(refresh)

    const mount: Slots["Service"]["mount"] = (anchorId, component, owner) => {
      const resolve = profile.anchors[anchorId]
      if (resolve === undefined) {
        const reason = `anchor ${anchorId} is not supported on Codex ${profile.name}`
        return Effect.logWarning(`[chatgpt-mod] ${reason}`).pipe(
          Effect.as({ _tag: "Unsupported", reason } as const),
        )
      }
      return Effect.acquireRelease(
        Effect.sync(() => {
          const state: AnchorState = anchors.get(anchorId) ?? {
            resolve,
            hosts: new Map(),
            mounts: new Set(),
          }
          anchors.set(anchorId, state)
          const entry: Mount = { component, owner, roots: new Map() }
          state.mounts.add(entry)
          sync(doc, profile, anchorId, state)
          return { state, entry }
        }),
        ({ state, entry }) =>
          Effect.sync(() => {
            for (const { root, element } of entry.roots.values()) {
              root.unmount()
              element.remove()
            }
            state.mounts.delete(entry)
            if (state.mounts.size === 0) {
              for (const key of state.hosts.keys()) dropInstance(state, key)
              anchors.delete(anchorId)
            }
          }),
      ).pipe(Effect.as({ _tag: "Mounted" } as const))
    }
    return { mount } satisfies Slots["Service"]
  })

export interface AnchorDiagnostic {
  readonly anchor: string
  readonly status: "resolved" | "unresolved" | "unsupported"
  /** Instances on screen (projects, messages…). */
  readonly instances: number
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
    if (resolve === undefined) return { anchor, status: "unsupported", instances: 0 }
    const instances = resolve(doc).length
    return { anchor, status: instances === 0 ? "unresolved" : "resolved", instances }
  })
  return { appVersion, profile: profile.name, exact, anchors }
}
