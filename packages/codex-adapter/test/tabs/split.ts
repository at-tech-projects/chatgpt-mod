import { expect } from "bun:test"

import { act } from "@testing-library/react"

import { fixture } from "../harness.ts"
import { kinds } from "./app.tsx"
import { ACTIVE, type AppScope, controller, tabsOf } from "./controller.ts"

/** Happy DOM has no layout engine. Supply the shell's measurements and check the active
 * type's sizing request against them. Only Codex lays out the individual tab buttons. */
export const nativeSplit = async (scope: AppScope) => {
  const root = document.createElement("div")
  root.innerHTML = await fixture("26-1209/tab-split.html")
  document.body.append(root)
  const grip = root.querySelector<HTMLElement>('[role="separator"]')
  const header = root.querySelector("header")
  const pane = root.querySelector("aside")
  if (!grip || !header || !pane) throw new Error("Missing native split")
  const buttons = header.querySelectorAll<HTMLElement>("[data-app-shell-tab-controller]")
  expect(buttons.length).toBe(tabsOf(scope).length)
  tabsOf(scope).forEach((tab, index) => {
    const button = buttons[index]
    if (!button) throw new Error("Missing tab button")
    button.dataset["tabId"] = tab.tabId
    button.addEventListener("click", () => {
      controller.activateTab(scope, tab.tabId)
    })
  })
  const tabWidths = () =>
    [...header.querySelectorAll("[data-app-shell-tab-controller]")].map(
      (tab) => getComputedStyle(tab).width,
    )
  let available = 1294.5
  const resize = (width: number, space = 1294.5) => {
    available = space
    grip.setAttribute("aria-valuemax", String(space - 320))
    grip.setAttribute("aria-valuenow", String(width))
    header.style.width = `${width}px`
    pane.style.width = `${width}px`
    window.dispatchEvent(new Event("resize"))
  }
  const check = (id: string) => {
    const tab = tabsOf(scope).find((entry) => entry === scope.get(ACTIVE))
    if (!tab) throw new Error("Missing active tab")
    expect(tab.tabId).toBe(id)
    const type = kinds.get(tab.kind ?? "")
    if (id.startsWith("chatgpt-mod:")) expect(Object.is(type, tab.tabType)).toBe(true)
    const config = type?.paneWidth?.(tab.props)
    const nativeWidth = Number(grip.getAttribute("aria-valuenow"))
    const width = config && "initialWidth" in config ? config.initialWidth(available) : nativeWidth
    expect(width).toBe(nativeWidth)
    expect(config).toBeUndefined()
    expect(header.style.width).toBe(`${width}px`)
    expect(pane.style.width).toBe(header.style.width)
  }
  const select = async (id: string) => {
    const widths = tabWidths()
    const button = [...buttons].find((item) => item.dataset["tabId"] === id)
    if (!button) throw new Error("Missing tab button")
    await act(async () => {
      button.click()
      // The controller publishes the selection in a microtask.
      await Promise.resolve()
    })
    check(id)
    expect(tabWidths()).toEqual(widths)
  }
  return { grip, resize, check, select }
}

/** Happy DOM has no layout engine. Deliver a resize synchronously, before any
 * pending style mutation could satisfy the assertion instead. */
export const simulatePaneResize = () => {
  const original = globalThis.ResizeObserver
  const observers = new Map<Element, () => void>()
  globalThis.ResizeObserver = class extends original {
    private readonly callback: ResizeObserverCallback
    constructor(callback: ResizeObserverCallback) {
      super(callback)
      this.callback = callback
    }
    override observe(target: Element) {
      observers.set(target, () => {
        const entry = {
          target,
          contentRect: target.getBoundingClientRect(),
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        }
        this.callback([entry], this)
      })
    }
    override disconnect() {
      observers.clear()
    }
  }
  return {
    observers,
    [Symbol.dispose]() {
      globalThis.ResizeObserver = original
    },
  }
}
