import { expect, test } from "bun:test"

import { copyHelpers, orphanHelpers, runHelpers } from "../../src/distributions/macos/helpers.ts"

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

test("next to other copies, only the helpers no running copy owns are stopped", () => {
  const root = "/Users/me/Library/Application Support/chatgpt-mod"
  const temp = "/private/var/folders/xy/T"
  const helpers = [
    { id: 101, exe: root + "/home/.codex/computer-use/service" },
    { id: 102, exe: temp + "/chatgpt-mod-automation-live1/home/.codex/computer-use/service" },
    { id: 103, exe: temp + "/chatgpt-mod-automation-gone2/home/.codex/computer-use/service" },
    { id: 104, exe: root + "/automation-abc/home/.cache/runtime/node" },
  ]
  const ids = (running: ReadonlyArray<{ run: string | undefined }>, recent = new Set<string>()) =>
    orphanHelpers(root, temp, helpers, running, recent).map((p) => p.id)
  // A persistent copy and one run are open: only the helper of the removed run is an orphan.
  expect(ids([{ run: undefined }, { run: "chatgpt-mod-automation-live1" }])).toEqual([103])
  // Only a run is open: the persistent home has no owner left.
  expect(ids([{ run: "chatgpt-mod-automation-live1" }])).toEqual([101, 103])
  // No copy runs: every helper is an orphan.
  expect(ids([])).toEqual([101, 102, 103, 104])
  // A recently marked run may still be starting its copy: its helpers stay.
  expect(ids([], new Set(["chatgpt-mod-automation-gone2"]))).toEqual([101, 102, 104])
})

test("stop --run selects the helpers of its own profile only", () => {
  const temp = "/private/var/folders/xy/T"
  const helpers = [
    { id: 201, exe: temp + "/chatgpt-mod-automation-a1/home/.codex/service" },
    { id: 202, exe: temp + "/chatgpt-mod-automation-a10/home/.codex/service" },
    { id: 203, exe: "/Users/me/Library/Application Support/chatgpt-mod/home/.codex/service" },
  ]
  expect(runHelpers(temp, "chatgpt-mod-automation-a1", helpers).map((p) => p.id)).toEqual([201])
})
