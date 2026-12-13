import { expect, test } from "bun:test"

import { selectProfile } from "../../src/profiles.ts"

const root = new URL("../../../../", import.meta.url)
const windowOn = (platform: string) => ({ navigator: { platform } })

test("each build family selects its own profile and anything else falls back", () => {
  const previous = selectProfile("26.1201.41126")
  expect([previous.profile.name, previous.exact]).toEqual(["26.1201", true])
  const current = selectProfile("26.1209.22210")
  expect([current.profile.name, current.exact]).toEqual(["26.1209.22210", true])
  for (const other of ["", "26.1209", "26.1209.22211", "26.1300.1", "27.0.0"]) {
    expect(selectProfile(other).exact).toBe(false)
  }
})

test("scoped worktrees need the exact 26.1209 build on Win32", () => {
  const { profile } = selectProfile("26.1209.22210")
  expect(profile.sessions.scopedWorktrees(windowOn("Win32"))).toBe(true)
  for (const platform of ["MacIntel", "Linux x86_64", "win32", ""]) {
    expect(profile.sessions.scopedWorktrees(windowOn(platform))).toBe(false)
  }
  expect(profile.sessions.scopedWorktrees(null)).toBe(false)
})

test("the 26.1201 profile and the fallback never scope worktrees", () => {
  for (const version of ["26.1201.41126", "26.1209.22211", "unknown"]) {
    const { profile } = selectProfile(version)
    expect(profile.sessions.scopedWorktrees(windowOn("Win32"))).toBe(false)
  }
})

test.each([
  ["26.1201.41126", "26-1201"],
  ["26.1209.22210", "26-1209"],
] as const)("profile %s names its own entry file in diagnostics", async (version, folder) => {
  const { source } = selectProfile(version).profile
  expect(source).toBe(`packages/codex-adapter/src/profiles/${folder}/index.ts`)
  expect(await Bun.file(new URL(source, root)).exists()).toBe(true)
})
