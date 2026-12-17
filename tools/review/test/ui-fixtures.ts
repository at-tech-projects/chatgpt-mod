import type { Shot } from "../src/model.ts"

export const shot: Shot = {
  id: "one",
  group: "first",
  plugin: "demo",
  folder: "Views",
  title: "First",
  theme: "dark",
  file: "view.ts",
  source: "",
  target: "",
  isolated: false,
  component: "",
  scene: "",
  appearance: "",
  paired: false,
  bounds: null,
  aria: "",
  hash: "png",
  width: 1,
  height: 1,
  created: "",
  previous: null,
}
export const session = {
  id: "demo",
  scope: "demo",
  name: "Test",
  archived: false,
  revision: 0,
  updated: "",
}
// Playwright route.fulfill requires a Node Buffer for a binary response.
// oxlint-disable-next-line no-restricted-globals
export const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
)
export const state = { session, entries: {}, undo: "", redo: "" }
