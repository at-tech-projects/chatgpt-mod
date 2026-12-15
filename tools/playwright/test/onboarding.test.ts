import { expect, test } from "bun:test"

import { onboardingFiles, onboardingWarning } from "../src/onboarding.ts"

const STATE = ".codex-global-state.json"
const seed = { profile: "26.1209.22210", files: { [STATE]: "{}" } }
const inexact = { appVersion: "26.1209.41427", profile: "26.1201.41126", exact: false }

test("a build that exactly matches the seeded profile gets no warning", () => {
  const build = { appVersion: "26.1209.22210", profile: "26.1209.22210", exact: true }
  expect(onboardingWarning(build, {}, seed)).toBeUndefined()
})

test("a build without an exact profile is named next to the seeded profile", () => {
  const warning = onboardingWarning(inexact, {}, seed)
  expect(warning).toContain("build 26.1209.41427")
  expect(warning).toContain("adapter profile 26.1209.22210")
  expect(warning).toContain("docs/adr/0042")
})

test("an exact build of another family is warned about", () => {
  const build = { appVersion: "26.1201.41126", profile: "26.1201.41126", exact: true }
  expect(onboardingWarning(build, {}, seed)).toContain("build 26.1201.41126")
})

test("unreadable diagnostics are warned about as an unknown build", () => {
  expect(onboardingWarning(undefined, {}, seed)).toContain("build unknown")
})

test("a questionnaire shown on purpose gets no warning", () => {
  expect(onboardingFiles({ onboarding: true }, seed)).toEqual({})
  expect(onboardingWarning(inexact, { onboarding: true }, seed)).toBeUndefined()
})

test("an onboarding state supplied by the scenario replaces the adapter's, without a warning", () => {
  const request = { seed: { [STATE]: '{"scenario":true}' } }
  expect(onboardingFiles(request, seed)).toEqual({})
  expect(onboardingWarning(inexact, request, seed)).toBeUndefined()
  expect(onboardingWarning(undefined, request, seed)).toBeUndefined()
})

test("other scenario files keep the adapter's onboarding state and its warning", () => {
  const request = { seed: { "notes.txt": "kept" } }
  expect(onboardingFiles(request, seed)).toEqual(seed.files)
  expect(onboardingWarning(inexact, request, seed)).toContain("build 26.1209.41427")
})

test("the default seed is the adapter's newest family", () => {
  const warning = onboardingWarning({ appVersion: "0.0.0", profile: "x", exact: false }, {})
  expect(warning).toMatch(/adapter profile \d+\.\d+\.\d+/u)
})
