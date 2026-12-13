import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { definePanel, definePlugin, Panels, registerPanel } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, fireEvent, within } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { fakeBridge, startCore } from "../harness.ts"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
  localStorage.clear()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const notes = definePanel({
  id: "notes",
  title: "Notes",
  component: () => <input aria-label="Draft" />,
})
const preview = definePanel({ ...notes, id: "preview", title: "Preview", width: 420, height: 640 })
let panels: Panels["Service"]
const plugin = definePlugin({
  id: "demo",
  inject: [Panels],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      panels = yield* Panels
      yield* registerPanel(notes)
      yield* registerPanel(preview)
    }),
})

const open = (id = "notes") => act(() => Effect.runPromise(panels.open("demo", id, "side")))
const size = (width: number) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
  window.dispatchEvent(new Event("resize"))
}
const separator = () => within(document.body).getByRole("separator", { name: "Largeur de Notes" })
const name = "chatgpt-mod:side-width:demo/notes"

test("the side splitter keeps the draft, respects the viewport and remembers each panel separately", async () => {
  size(1280)
  localStorage.setItem(name, "invalid")
  const core = await startCore([plugin])
  try {
    await open()
    const grip = separator()
    const panel = within(document.body).getByRole("complementary", { name: "Notes" })
    const draft = within(panel).getByRole("textbox")
    expect(grip.tabIndex).toBe(0)
    expect(grip.getAttribute("aria-controls")).toBe(panel.id)
    expect(grip.getAttribute("aria-orientation")).toBe("vertical")
    expect(panel.style.width).toBe("336px")
    grip.focus()
    expect(fireEvent.keyDown(grip, { key: "ArrowLeft" })).toBe(false)
    expect(grip.getAttribute("aria-valuenow")).toBe("346")
    expect(grip.getAttribute("aria-valuetext")).toBe("346 px")
    expect(document.activeElement).toBe(grip)
    expect(fireEvent.keyDown(grip, { key: "Tab" })).toBe(true)
    size(500)
    expect(panel.style.width).toBe("280px")
    size(240)
    expect(panel.style.width).toBe("216px")
    expect(localStorage.getItem(name)).toBe("346")
    size(1280)
    expect(panel.style.width).toBe("346px")
    expect(within(panel).getByRole("textbox")).toBe(draft)
    fireEvent.keyDown(grip, { key: "Home" })
    expect(grip.getAttribute("aria-valuemin")).toBe("280")
    expect(panel.style.width).toBe("280px")
    fireEvent.keyDown(grip, { key: "End" })
    expect(grip.getAttribute("aria-valuemax")).toBe("628")
    expect(panel.style.width).toBe("628px")
    fireEvent.keyDown(grip, { key: "ArrowRight" })
    fireEvent.click(within(panel).getByRole("button", { name: "Fermer Notes" }))
    expect(panel.isConnected).toBe(false)
    await open("preview")
    await open()
    expect(separator().getAttribute("aria-valuenow")).toBe("618")
    expect(
      within(document.body)
        .getByRole("separator", { name: "Largeur de Preview" })
        .getAttribute("aria-valuenow"),
    ).toBe("420")
  } finally {
    await core.close()
  }
  expect(document.querySelector('[role="separator"]')).toBeNull()
})

test("only the captured pointer commits the width and cancelling restores the previous size", async () => {
  size(1280)
  const core = await startCore([plugin])
  try {
    await open()
    const grip = separator()
    const captures: number[] = []
    grip.setPointerCapture = (id) => {
      captures.push(id)
    }
    const pointer = (type: string, clientX: number, pointerId = 1) =>
      grip.dispatchEvent(new PointerEvent(type, { pointerId, clientX, button: 0 }))
    pointer("pointerdown", 900)
    pointer("pointermove", 800)
    expect(captures).toEqual([1])
    expect(grip.getAttribute("aria-valuenow")).toBe("436")
    pointer("pointerup", 100, 2)
    expect(localStorage.getItem(name)).toBeNull()
    pointer("pointercancel", 800)
    expect(grip.getAttribute("aria-valuenow")).toBe("336")
    pointer("pointerdown", 900)
    pointer("pointerup", 820)
    expect(localStorage.getItem(name)).toBe("416")
    pointer("pointerdown", 820)
    pointer("pointermove", 20)
    pointer("lostpointercapture", 20)
    expect(grip.getAttribute("aria-valuenow")).toBe("416")
    size(500)
    pointer("pointerdown", 220)
    pointer("pointerup", 220)
    size(1280)
    expect(grip.getAttribute("aria-valuenow")).toBe("416")
  } finally {
    await core.close()
  }
})

test("a detached panel uses its own window size and has no floating splitter", async () => {
  const { bridge, invoked } = fakeBridge()
  const core = await startCore([plugin], { bridge, windowPanel: "demo/preview" })
  try {
    await act(() => Effect.runPromise(panels.open("demo", "preview", "window")))
    expect(invoked).toContainEqual({
      channel: "o",
      payload: { plugin: "demo", panel: "preview", title: "Preview", width: 420, height: 640 },
    })
    expect(within(document.body).getByRole("complementary", { name: "Preview" })).toBeDefined()
    expect(within(document.body).queryByRole("separator")).toBeNull()
  } finally {
    await core.close()
  }
})
