import { expect, test } from "bun:test"

import { reviewed } from "../src/export/selection.ts"
import { captures } from "../src/server/report.ts"
import { png, state } from "./ui-fixtures.ts"

test("two-theme exports pair dark and light even when Standard comes first", () => {
  const attachments = [{ name: "image", contentType: "image/png", body: png.toString("base64") }]
  const specs = ["Panel", "Panel · dark", "Panel · light"].map((title) => ({
    file: "plugins/demo/test/playwright/Panel.component.pw.ts",
    title,
    tests: [{ results: [{ status: "passed", attachments }] }],
  }))
  const shots = captures({ suites: [{ specs }] }, () => "", "").map(({ shot }) => shot)
  const items = reviewed(
    {
      shots,
      read: () => ({
        decision: "change",
        notes: [{ id: "1", body: "Aligner", priority: "Haute", both: true, zone: null }],
      }),
      snapshot: () => state,
    },
    "demo",
  )
  expect(items.map(({ shot, alternate }) => [shot.theme, alternate?.theme])).toEqual([
    ["default", undefined],
    ["dark", "light"],
    ["light", "dark"],
  ])
})
