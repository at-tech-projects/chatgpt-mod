import { expect, test } from "bun:test"

import { repositoryMetadata } from "@chatgpt-mod/shared"

test("local repository metadata must describe a non-bare root without redirects", () => {
  expect(repositoryMetadata.acceptsConfig("[core]\n")).toBe(true)
  expect(repositoryMetadata.acceptsConfig("[CORE]\r\n\tbare = false\r\n")).toBe(true)
  expect(repositoryMetadata.acceptsConfig("[remote]\n")).toBe(false)
  for (const extra of [
    "bare",
    "BARE = true",
    "worktree = ../other",
    "[include]\npath = other",
    '[includeIf "x"]\npath = other',
  ]) {
    expect(repositoryMetadata.acceptsConfig("[core]\n\t" + extra)).toBe(false)
  }
})
