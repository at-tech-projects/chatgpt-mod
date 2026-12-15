import { expect, test } from "bun:test"

import {
  listScenes,
  sceneBrowser,
  scenesOrigin,
  scenesServer,
  selectsComponents,
} from "../src/components.ts"

// A fresh environment each time: nothing inherited from a runner.
const selects = (argv: ReadonlyArray<string>) => selectsComponents(argv, {})

test("a desktop-only command line does not start the scene server", () => {
  const cli = ["bun", "playwright", "test"]
  expect(selects(cli)).toBe(true)
  expect(selects([...cli, "--ui"])).toBe(true)
  expect(selects([...cli, "--project=components"])).toBe(true)
  expect(selects([...cli, "--project=desktop", "--project", "comp*"])).toBe(true)
  expect(selects([...cli, "--project=desktop"])).toBe(false)
  expect(selects([...cli, "--project", "desktop"])).toBe(false)
})

test("every name after --project counts, up to the next flag", () => {
  const cli = ["bun", "playwright", "test"]
  expect(selects([...cli, "--project", "desktop", "components"])).toBe(true)
  expect(selects([...cli, "--project", "components", "desktop"])).toBe(true)
  expect(selects([...cli, "--project", "desktop", "desktop", "--ui"])).toBe(false)
  expect(selects([...cli, "--project", "desktop", "--ui", "components"])).toBe(false)
  expect(selects([...cli, "--project=desktop", "--project", "desktop", "components"])).toBe(true)
})

test("the workers keep the answer of the runner, whose command line they do not see", () => {
  const env: Record<string, string | undefined> = {}
  expect(selectsComponents(["bun", "playwright", "test", "--project=desktop"], env)).toBe(false)
  expect(selectsComponents(["bun", "worker"], env)).toBe(false)
})

test("the components project uses the Chromium chosen by tools/visual", () => {
  expect(sceneBrowser({ ...Bun.env, CHATGPT_MOD_BROWSER: "/opt/chromium" })).toBe("/opt/chromium")
})

test("Playwright reuses a scene server only when it answers for this checkout", () => {
  const url = new URL(scenesServer.url)
  expect(url.origin).toBe(scenesOrigin)
  expect(url.pathname).toBe("/checkout")
  const repository = Bun.fileURLToPath(new URL("../../..", import.meta.url))
  expect(url.searchParams.get("root")).toBe(repository.replace(/[\\/]$/u, ""))
})

test("the scene index lists the kit gallery and unique scene ids", () => {
  const scenes = listScenes()
  expect(scenes.map((scene) => scene.id)).toContain("gallery/tokens")
  expect(new Set(scenes.map((scene) => scene.id)).size).toBe(scenes.length)
  for (const scene of scenes) expect(scene.themes).toEqual(["dark", "light"])
})
