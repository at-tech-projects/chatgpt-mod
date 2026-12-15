import { expect, test } from "bun:test"

import { onboardingWarning } from "../src/onboarding.ts"

const seed = { profile: "26.1209.22210", files: {} }

test("a build that exactly matches the seeded profile gets no warning", () => {
  const build = { appVersion: "26.1209.22210", profile: "26.1209.22210", exact: true }
  expect(onboardingWarning(build, seed)).toBeUndefined()
})

test("a build without an exact profile is named next to the seeded profile", () => {
  const build = { appVersion: "26.1209.41427", profile: "26.1201.41126", exact: false }
  const warning = onboardingWarning(build, seed)
  expect(warning).toContain("build 26.1209.41427")
  expect(warning).toContain("adapter profile 26.1209.22210")
  expect(warning).toContain("docs/adr/0042")
})

test("an exact build of another family is warned about", () => {
  const build = { appVersion: "26.1201.41126", profile: "26.1201.41126", exact: true }
  expect(onboardingWarning(build, seed)).toContain("build 26.1201.41126")
})

test("unreadable diagnostics are warned about as an unknown build", () => {
  expect(onboardingWarning(undefined, seed)).toContain("build unknown")
})

test("the default seed is the adapter's newest family", () => {
  const warning = onboardingWarning({ appVersion: "0.0.0", profile: "x", exact: false })
  expect(warning).toMatch(/adapter profile \d+\.\d+\.\d+/u)
})
