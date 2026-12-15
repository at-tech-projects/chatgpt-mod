import { Anchors, type Slots } from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import { useState } from "react"

import type { BuildProfile } from "../profiles.ts"
import { SURFACE_ATTRIBUTES } from "../surfaces/attributes.ts"
import type { Witness } from "./behavior.ts"

const anchor = Anchors.Sidebar.ProjectsHeader.id
const hostSelector = `[${SURFACE_ATTRIBUTES.anchor}="${anchor}"]`
const marker = "button[data-chatgpt-mod-header-witness]"
const owner = { id: "qualification-header", name: "Header witness" }

// Keep native nodes in place. The slot service alone owns insertion and removal.
const baseline = (doc: Document, list: Element, parent: Element) => {
  const tree = parent.cloneNode(true)
  const nodes = [...parent.querySelectorAll("*")]
  const focus = doc.activeElement
  const original = new Set(doc.querySelectorAll(hostSelector))
  const restored = () => {
    const current = parent.querySelectorAll("*")
    return (
      parent.isConnected &&
      parent.isEqualNode(tree) &&
      doc.activeElement === focus &&
      current.length === nodes.length &&
      nodes.every((node, index) => current[index] === node)
    )
  }
  const snapshot = (button: HTMLButtonElement | null, pressed: boolean) => {
    // At rest an existing shared host belongs to the other plugins. While mounted it must be unique.
    const hosts = [...doc.querySelectorAll(hostSelector)].filter(
      (host) => button !== null || !original.has(host) || host.querySelector(marker) !== null,
    )
    const buttons = doc.querySelectorAll(marker)
    const host = hosts[0]
    return {
      hosts: hosts.length,
      beforeList: host?.parentElement === parent && host.nextSibling === list,
      buttons: buttons.length,
      focusable:
        button !== null &&
        buttons[0] === button &&
        button.closest(hostSelector) === host &&
        button.tabIndex >= 0 &&
        !button.matches(":disabled") &&
        button.closest("[hidden],[inert]") === null &&
        button.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        button.getAttribute("aria-pressed") === String(pressed),
    }
  }
  return { snapshot, restored }
}

const until = (ready: () => boolean) =>
  Effect.gen(function* () {
    for (let poll = 0; poll < 40 && !ready(); poll += 1) yield* Effect.sleep("25 millis")
  })

/** Mount a fresh React root, exercise only its own ref and wait for the state change to commit. */
const exercise = (slots: Slots["Service"], view: ReturnType<typeof baseline>, effect: () => void) =>
  Effect.gen(function* () {
    const ref: { current: HTMLButtonElement | null } = { current: null }
    const Button = () => {
      const [pressed, setPressed] = useState(false)
      return (
        <button
          ref={ref}
          type="button"
          data-chatgpt-mod-header-witness=""
          aria-pressed={pressed}
          onClick={(event) => {
            event.stopPropagation()
            effect()
            setPressed(true)
          }}
        >
          Header witness
        </button>
      )
    }
    yield* slots.mount(anchor, Button, owner)
    yield* until(() => ref.current !== null)
    const button = ref.current
    const mounted = view.snapshot(button, false)
    if (
      button !== null &&
      mounted.focusable &&
      mounted.beforeList &&
      mounted.hosts === 1 &&
      mounted.buttons === 1
    ) {
      button.click()
      yield* until(() => button.getAttribute("aria-pressed") === "true")
    }
    return { mounted, rendered: view.snapshot(button, true), button }
  }).pipe(Effect.scoped)

const headerView = (doc: Document, profile: BuildProfile) => {
  const list = doc.querySelector(profile.sidebar.project)?.parentElement
  const parent = list?.parentElement
  return list && parent && doc.querySelector(marker) === null ? baseline(doc, list, parent) : null
}

/** Two scoped registrations exercise disappearance and return without editing the project list. */
export const observeHeaderWitness = (
  doc: Document,
  profile: BuildProfile,
  slots: Slots["Service"],
): Effect.Effect<Witness["header"]> =>
  Effect.gen(function* () {
    const view = headerView(doc, profile)
    if (view === null) return
    let count = 0
    const click = () => {
      count += 1
    }
    const actions = [count]
    const first = yield* exercise(slots, view, click)
    actions.push(count)
    const absent = view.snapshot(null, false)
    const clean = view.restored() && first.button?.isConnected === false
    const second = yield* exercise(slots, view, click)
    actions.push(count)
    // A detached button must have lost its listener with the React root.
    if (second.button?.isConnected === false) second.button.click()
    actions.push(count)
    return {
      mounted: first.mounted,
      rendered: first.rendered,
      absent,
      restored: second.mounted,
      unloaded: view.snapshot(null, false),
      nativeRestored: clean && view.restored() && second.button?.isConnected === false,
      actions,
    }
  })
