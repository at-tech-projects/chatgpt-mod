import { describe, expect, test } from "bun:test"

import { devtoolsEndpoint } from "../src/attach.ts"
import { lastJsonObject } from "../src/patcher.ts"
import { repositoryPath, skipReason, slug } from "../src/platform.ts"
import { surfaceSelector } from "../src/surface.ts"

describe("launch output", () => {
  test("reads the last indented JSON object after log lines", () => {
    const stdout =
      'timestamp=… level=INFO message="copy ready"\n{\n  "pid": 4,\n  "run": "chatgpt-mod-automation-a1"\n}\n'
    expect(lastJsonObject(stdout)).toEqual({ pid: 4, run: "chatgpt-mod-automation-a1" })
  })

  test("returns undefined without a complete object", () => {
    expect(lastJsonObject("Run chatgpt-mod stop first")).toBeUndefined()
    expect(lastJsonObject('{\n  "pid": ')).toBeUndefined()
  })
})

describe("availability", () => {
  test("runs where the patcher has a disposable launch", () => {
    expect(skipReason({}, "macos")).toBeUndefined()
    expect(skipReason({}, "windows")).toBe("disposable copy not available on windows")
    expect(skipReason({}, "linux")).toBe("disposable copy not available on linux")
  })

  test("can be skipped on request", () => {
    expect(skipReason({ CHATGPT_MOD_DESKTOP_SKIP: "1" }, "macos")).toBe(
      "CHATGPT_MOD_DESKTOP_SKIP=1",
    )
  })
})

const line = (port: number, id: string) =>
  "DevTools listening on ws://127.0.0.1:" + String(port) + "/devtools/browser/" + id + "\n"

describe("debug endpoint", () => {
  test("is the one the copy announced on its own port", () => {
    const log = "starting\n" + line(9401, "0d4c-11") + "[main] ready\n"
    expect(devtoolsEndpoint(log, 9401)).toBe("ws://127.0.0.1:9401/devtools/browser/0d4c-11")
  })

  test("is missing when the copy could not listen on the port it was given", () => {
    // Another process took the port: Chromium prints an error instead of the line.
    expect(devtoolsEndpoint("Cannot start http server for devtools.\n", 9401)).toBeUndefined()
    expect(devtoolsEndpoint(line(9555, "aa"), 9401)).toBeUndefined()
  })
})

describe("output names", () => {
  test("follow the path of the test file, so that plugins do not overwrite each other", () => {
    const root = Bun.fileURLToPath(new URL("../../../", import.meta.url))
    const name = (plugin: string) =>
      slug(repositoryPath(root + "plugins/" + plugin + "/test/playwright/smoke.desktop.pw.ts"))
    expect(name("a")).toBe("plugins-a-test-playwright-smoke.desktop.pw.ts")
    expect(name("a")).not.toBe(name("b"))
    expect(repositoryPath("/elsewhere/smoke.desktop.pw.ts")).toBe("/elsewhere/smoke.desktop.pw.ts")
  })
})

describe("surface selector", () => {
  test("delegates a valid target to the surface engine", () => {
    expect(surfaceSelector("anchor:new-chat.setup")).toBe("surface=anchor:new-chat.setup")
    expect(surfaceSelector("panel:demo/board")).toBe("surface=panel:demo/board")
  })

  test("refuses a CSS selector or an unknown kind", () => {
    expect(() => surfaceSelector(".composer textarea")).toThrow("invalid surface target")
    expect(() => surfaceSelector("button:Send")).toThrow("invalid surface target")
  })
})
