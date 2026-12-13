import { expect, test } from "bun:test"

import { selectProfile } from "../../src/profiles.ts"
import { localGuards } from "../../src/sessions/guard-config.ts"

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

test("the exact 26.1209 build names the local guard of Win32 and MacIntel windows only", () => {
  const { profile } = selectProfile("26.1209.22210")
  expect(profile.sessions.localGuard(windowOn("Win32"))).toBe(localGuards.windows)
  expect(profile.sessions.localGuard(windowOn("MacIntel"))).toBe(localGuards.macos)
  for (const platform of ["Linux x86_64", "win32", "macintel", "MacPPC", "iPhone", ""]) {
    expect(profile.sessions.localGuard(windowOn(platform))).toBeNull()
  }
  expect(profile.sessions.localGuard(null)).toBeNull()
})

test("the 26.1201 profile and the fallback never name a local guard", () => {
  for (const version of ["26.1201.41126", "26.1209.22211", "unknown"]) {
    const { profile } = selectProfile(version)
    for (const platform of ["Win32", "MacIntel"])
      expect(profile.sessions.localGuard(windowOn(platform))).toBeNull()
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
