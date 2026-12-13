import { expect, test } from "bun:test"

import { ContextMenuPrepare, ShortcutsSet, WindowControl } from "@chatgpt-mod/protocol"
import { Schema } from "effect"

const control = Schema.decodeUnknownExit(WindowControl)

test("only declared window actions on known windows pass the bridge", () => {
  expect(control({ window: "self", action: { type: "minimize" } })._tag).toBe("Success")
  expect(control({ window: "example-panel/projects", action: { type: "focus" } })._tag).toBe(
    "Success",
  )
  expect(control({ window: "self", action: { type: "set-opacity", value: 0 } })._tag).toBe(
    "Failure",
  )
  expect(control({ window: "../other", action: { type: "close" } })._tag).toBe("Failure")
  const huge = { type: "set-bounds", bounds: { width: 99_999 } }
  expect(control({ window: "self", action: huge })._tag).toBe("Failure")
})

test("menu entries carry embedded icons only, and shortcuts a bounded list", () => {
  const prepare = Schema.decodeUnknownExit(ContextMenuPrepare)
  const entry = { id: "chatgpt-mod:1:0", label: "Citer" }
  expect(prepare({ items: [{ ...entry, icon: "data:image/png;base64,AAAA" }] })._tag).toBe(
    "Success",
  )
  expect(prepare({ items: [{ ...entry, icon: "file:///C:/secret.png" }] })._tag).toBe("Failure")
  const chord = { id: "a:1", key: "k", ctrl: true, alt: false, shift: false, meta: false }
  const shortcuts = Schema.decodeUnknownExit(ShortcutsSet)
  expect(shortcuts({ shortcuts: [chord] })._tag).toBe("Success")
  expect(shortcuts({ shortcuts: Array.from({ length: 201 }, () => chord) })._tag).toBe("Failure")
})
