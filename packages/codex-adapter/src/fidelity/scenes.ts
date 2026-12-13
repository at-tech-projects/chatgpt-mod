import { Effect } from "effect"

import type { CodexUiStatus } from "../codex-react/index.ts"
import type { BuildProfile } from "../profiles.ts"
import { firstVisible } from "./pair.ts"
import { type ButtonSample, buttonProps } from "./samples.tsx"

const press = (element: HTMLElement, key: string) => {
  element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
}

/** Open and close only the app menu owned by the measured trigger. */
export const openMenu = (doc: Document, profile: BuildProfile) =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const trigger = firstVisible(doc, profile.fidelity.menuTrigger)
      if (!(trigger instanceof HTMLElement)) return null
      const keyboard = profile.fidelity.menuInteraction === "keyboard"
      if (keyboard) {
        if (trigger.getAttribute("aria-expanded") !== "false") return null
        press(trigger, "ArrowDown")
      } else trigger.click()
      yield* Effect.sleep("200 millis")
      const id = trigger.getAttribute(keyboard ? "aria-controls" : "commandfor")
      const menu = id === null ? null : doc.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`)
      if (keyboard && menu?.getAttribute("aria-labelledby") !== trigger.id) return null
      return menu
    }),
    (menu) =>
      Effect.sync(() => {
        if (menu === null) return
        if (profile.fidelity.menuInteraction === "keyboard") press(menu, "Escape")
        else if (menu.matches(":popover-open")) menu.hidePopover()
      }),
  )

/**
 * The app's own Tooltip, forced open around the app's own Button, rendered with the app's React
 * and its context values (the app shows tooltips on hover only).
 */
export const codexTooltip = (doc: Document, status: CodexUiStatus) =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      if (status._tag === "Unavailable") return null
      const { ui } = status
      const tooltip = ui.component("tooltip")
      const button = ui.component("button")
      if (tooltip === undefined || button === undefined) return null
      const container = doc.createElement("div")
      container.setAttribute("style", "position:fixed;left:50%;top:50%")
      doc.body.append(container)
      const root = ui.react.createRoot(container)
      const trigger = ui.react.element(
        button,
        { color: "secondary", variant: "ghost", size: "md" },
        "Trigger",
      )
      const element = ui.react.element(
        tooltip,
        { forceOpen: true, content: "Tooltip", side: "top" },
        trigger,
      )
      ui.react.flushSync(() => {
        root.render(ui.withContexts(element))
      })
      yield* Effect.sleep("200 millis")
      return { root, container }
    }),
    (rendered) =>
      Effect.sync(() => {
        rendered?.root.unmount()
        rendered?.container.remove()
      }),
  )

const MATRIX_STYLE =
  "position:fixed;left:0;top:0;display:flex;flex-wrap:wrap;gap:4px;visibility:hidden;pointer-events:none"

/**
 * The app's own Button rendered by the app's React for every sample (data-fidelity-id = sample
 * id): references free of the overrides buttons get from where the app places them.
 */
export const codexButtons = (
  doc: Document,
  status: CodexUiStatus,
  samples: ReadonlyArray<ButtonSample>,
) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      if (status._tag === "Unavailable") return null
      const { ui } = status
      const button = ui.component("button")
      if (button === undefined) return null
      const container = doc.createElement("div")
      container.setAttribute("style", MATRIX_STYLE)
      doc.body.append(container)
      const root = ui.react.createRoot(container)
      const icon = ui.react.element("svg", { width: 16, height: 16, viewBox: "0 0 16 16" })
      const buttons = samples.map((item) =>
        ui.react.element(
          button,
          { ...buttonProps(item), key: item.id, "data-fidelity-id": item.id },
          item.uniform === true ? icon : "Label",
        ),
      )
      ui.react.flushSync(() => {
        root.render(
          ui.withContexts(ui.react.element("div", { style: { display: "contents" } }, ...buttons)),
        )
      })
      return { root, container }
    }),
    (rendered) =>
      Effect.sync(() => {
        rendered?.root.unmount()
        rendered?.container.remove()
      }),
  ).pipe(Effect.map((rendered) => rendered?.container ?? null))
