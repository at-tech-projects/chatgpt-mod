import type { AnchorProps, Owner, Slots } from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import type { ComponentType } from "react"
import { createElement } from "react"
import { createRoot, type Root } from "react-dom/client"

import type { ModsDirectory } from "../mods-settings/directory.ts"
import {
  type AnchorResolver,
  type AnchorTarget,
  type BuildProfile,
  selectProfile,
} from "../profiles.ts"
import { SURFACE_ATTRIBUTES } from "../surfaces/attributes.ts"
import { addStyle, type DomWatcher } from "./dom.ts"

/**
 * Anchors of the Mods settings page: each component gets a section labelled with its plugin, and
 * renders only while the directory says its page is open (docs/adr/0031).
 */
const FRAMED = new Set(["settings.section"])

// An empty React root must not create even a flex gap in the native footer.
const ABOVE = "composer.above"
const ABOVE_HOST = `[${SURFACE_ATTRIBUTES.anchor}="${ABOVE}"]`
const ABOVE_STYLE = `
${ABOVE_HOST} { display:contents }
${ABOVE_HOST} > div {
  display:block; box-sizing:border-box; width:100%; min-width:0; pointer-events:auto;
}
${ABOVE_HOST} > div:empty { display:none }`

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

/** The page titles the open plugin: the section only names it for assistive technologies. */
const frame = (doc: Document, owner: Owner) => {
  const section = doc.createElement("section")
  section.setAttribute(SURFACE_ATTRIBUTES.section, owner.id)
  section.setAttribute("aria-label", owner.name)
  return section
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
  const framed = FRAMED.has(anchorId)
  const element = framed ? frame(doc, mount.owner) : doc.createElement("div")
  if (!framed && anchorId !== ABOVE) element.setAttribute("style", "display:contents")
  host.append(element)
  const root = createRoot(element)
  root.render(createElement(mount.component, target.props))
  mount.roots.set(target.key, { element, root, props })
}

const dropRoot = (mount: Mount, key: string) => {
  const instance = mount.roots.get(key)
  instance?.root.unmount()
  instance?.element.remove()
  mount.roots.delete(key)
}

const dropInstance = (state: AnchorState, key: string) => {
  for (const mount of state.mounts) dropRoot(mount, key)
  state.hosts.get(key)?.remove()
  state.hosts.delete(key)
}

/** Removes one mounted component everywhere; true when the anchor has no component left. */
const unmount = (state: AnchorState, entry: Mount) => {
  for (const key of entry.roots.keys()) dropRoot(entry, key)
  state.mounts.delete(entry)
  if (state.mounts.size > 0) return false
  for (const key of state.hosts.keys()) dropInstance(state, key)
  return true
}

/**
 * Brings the instances of one anchor in line with the page: add, move back, remove. Without a
 * Mods directory (tests of other surfaces), settings sections all render.
 */
const sync = (
  doc: Document,
  profile: BuildProfile,
  anchorId: string,
  state: AnchorState,
  mods: ModsDirectory | undefined,
) => {
  const targets = state.mounts.size === 0 ? [] : state.resolve(doc)
  const keys = new Set(targets.map((target) => target.key))
  for (const key of state.hosts.keys()) if (!keys.has(key)) dropInstance(state, key)
  for (const target of targets) {
    const host = state.hosts.get(target.key) ?? doc.createElement("div")
    if (!state.hosts.has(target.key)) {
      host.setAttribute(SURFACE_ATTRIBUTES.anchor, anchorId)
      host.setAttribute("style", profile.hostStyles[anchorId] ?? "")
      state.hosts.set(target.key, host)
    }
    placeHost(host, target)
    for (const mount of state.mounts) {
      const hidden = FRAMED.has(anchorId) && mods?.isLive(mount.owner.id) === false
      if (hidden) dropRoot(mount, target.key)
      else renderInto(doc, anchorId, host, mount, target)
    }
  }
}

/** Renders again as soon as a mod's settings page opens or closes. */
const followMods = (mods: ModsDirectory | undefined, refresh: () => void) =>
  mods === undefined
    ? Effect.void
    : Effect.acquireRelease(
        Effect.sync(() => mods.subscribe(refresh)),
        (unsubscribe) => Effect.sync(unsubscribe),
      )

/**
 * Slots for a Codex build. Each anchor instance (one per project row, per message…) gets a host
 * element placed where the profile says and moved back after React re-renders; every mounted
 * component has its own React root in each instance. Settings sections are listed in the Mods
 * directory and rendered only while their page is open. Unknown anchors are Unsupported.
 */
export const makeSlots = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  mods?: ModsDirectory,
) =>
  Effect.gen(function* () {
    yield* addStyle(doc, ABOVE_STYLE)
    const anchors = new Map<string, AnchorState>()
    const refresh = () => {
      for (const [anchorId, state] of anchors) sync(doc, profile, anchorId, state, mods)
    }
    yield* watcher.subscribe(refresh)
    yield* followMods(mods, refresh)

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
          const unlist = FRAMED.has(anchorId) ? mods?.register(owner) : undefined
          sync(doc, profile, anchorId, state, mods)
          return { state, entry, unlist }
        }),
        ({ state, entry, unlist }) =>
          Effect.sync(() => {
            if (unmount(state, entry)) anchors.delete(anchorId)
            unlist?.()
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
