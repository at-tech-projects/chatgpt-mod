import { expect, test } from "bun:test"

import { copyHelpers } from "../../src/distributions/macos/helpers.ts"

test("only helpers running from the copy's homes are stopped with it", () => {
  const root = "/Users/me/Library/Application Support/chatgpt-mod"
  const temp = "/private/var/folders/xy/T"
  const service = "/.codex/computer-use/Codex Computer Use.app/Contents/MacOS/SkyComputerUseService"
  const listing = [
    "  101 " + root + "/home" + service,
    "  102 " + temp + "/chatgpt-mod-automation-h1Y12B/home" + service,
    "  103 " + root + "/automation-abc/home/.cache/runtime/node",
    "  104 /Users/me" + service,
    "  105 " + root + "/app-" + "a".repeat(64) + "/ChatGPT Mods.app/Contents/MacOS/ChatGPT",
    "  106 " + temp + "/other-automation-x/home" + service,
    "  107 " + temp + "/chatgpt-mod-automation-h1Y12B/tmp/recette/node",
    "    1 " + root + "/home/launchd",
  ].join("\n")
  expect(copyHelpers(root, temp, listing).map((p) => p.id)).toEqual([101, 102, 103])
})
