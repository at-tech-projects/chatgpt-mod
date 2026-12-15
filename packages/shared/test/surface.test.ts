import { expect, test } from "bun:test"

import {
  type ParsedSurfaceTarget,
  parseSurfaceTarget,
  SURFACE_KINDS,
  surfaceTarget,
} from "@chatgpt-mod/shared"

test.each<[string, ParsedSurfaceTarget]>([
  ["anchor:new-chat.setup", { kind: "anchor", id: "new-chat.setup" }],
  ["panel:notes/editor", { kind: "panel", id: "notes/editor" }],
  ["tab:board/board", { kind: "tab", id: "board/board" }],
  ["section:notes", { kind: "section", id: "notes" }],
])("%s names one kind of surface and its id", (value, parsed) => {
  expect(parseSurfaceTarget(value)).toEqual(parsed)
})

test.each([
  ["no kind", "new-chat.setup"],
  ["unknown kind", "button:save"],
  ["empty id", "anchor:"],
  ["empty kind", ":notes"],
  ["panel without plugin", "panel:editor"],
  ["panel with an empty part", "panel:notes/"],
  ["tab with a nested id", "tab:board/a/b"],
  ["section with a slash", "section:notes/editor"],
  ["anchor with a slash", "anchor:new-chat/setup"],
  ["kind in another case", "Anchor:app.overlay"],
])("a target with %s is refused", (_, value) => {
  expect(parseSurfaceTarget(value)).toBeUndefined()
})

test("a built target parses back to its kind and id", () => {
  const ids = { anchor: "app.overlay", panel: "notes/editor", tab: "board/list", section: "notes" }
  for (const kind of SURFACE_KINDS) {
    const target = surfaceTarget(kind, ids[kind])
    expect(target).toBe(`${kind}:${ids[kind]}`)
    expect(parseSurfaceTarget(target)).toEqual({ kind, id: ids[kind] })
  }
})
