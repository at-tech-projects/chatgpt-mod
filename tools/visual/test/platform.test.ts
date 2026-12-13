import { expect, test } from "bun:test"

import { visualFiles } from "../src/platform.ts"

test("macOS snapshots cannot overwrite Windows themes or references", () => {
  expect(visualFiles("Win32")).toEqual({
    theme: "codex-theme.json",
    references: "references",
    output: ".output",
  })
  expect(visualFiles("MacIntel")).toEqual({
    theme: "codex-theme-macos.json",
    references: "references/macos",
    output: ".output/macos",
  })
})
