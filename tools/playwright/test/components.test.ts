import { expect, test } from "bun:test"

import { listScenes, sceneBrowser, selectsComponents } from "../src/components.ts"

test("a desktop-only command line does not start the scene server", () => {
  const cli = ["bun", "playwright", "test"]
  expect(selectsComponents(cli)).toBe(true)
  expect(selectsComponents([...cli, "--ui"])).toBe(true)
  expect(selectsComponents([...cli, "--project=components"])).toBe(true)
  expect(selectsComponents([...cli, "--project=desktop", "--project", "comp*"])).toBe(true)
  expect(selectsComponents([...cli, "--project=desktop"])).toBe(false)
  expect(selectsComponents([...cli, "--project", "desktop"])).toBe(false)
})

test("the components project uses the Chromium chosen by tools/visual", () => {
  expect(sceneBrowser({ ...Bun.env, CHATGPT_MOD_BROWSER: "/opt/chromium" })).toBe("/opt/chromium")
})

test("the scene index lists the kit gallery and unique scene ids", () => {
  const scenes = listScenes()
  expect(scenes.map((scene) => scene.id)).toContain("gallery/tokens")
  expect(new Set(scenes.map((scene) => scene.id)).size).toBe(scenes.length)
  for (const scene of scenes) expect(scene.themes).toEqual(["dark", "light"])
})
