import { expect, test } from "bun:test"

import { Schema } from "effect"

import { NEWEST_ONBOARDED_SEED, onboardedSeed } from "../../../src/profiles/onboarding.ts"

const STATE_FILE = ".codex-global-state.json"
const VERSION = "26.1209.22210"

/** Atom groups of the state file, each mapping atom names to values. */
const Atoms = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Unknown))
const decodeAtoms = Schema.decodeUnknownSync(Schema.fromJsonString(Atoms))

/** Onboarding atoms of .codex-global-state.json, recorded on build 26.1209 after the questionnaire. */
const recorded = decodeAtoms(
  await Bun.file(new URL("../../fixtures/26-1209/onboarded-state.json", import.meta.url)).text(),
)

const seeded = () => {
  const text = onboardedSeed(VERSION)[STATE_FILE]
  expect(text).toBeString()
  return decodeAtoms(text)
}

test("the 26.1209 seed writes only atoms recorded on that build, with their recorded values", () => {
  expect(Object.keys(onboardedSeed(VERSION))).toEqual([STATE_FILE])
  for (const [group, atoms] of Object.entries(seeded())) {
    for (const [key, value] of Object.entries(atoms)) expect(value).toEqual(recorded[group]?.[key])
  }
})

test("the 26.1209 seed writes every onboarding atom the build recorded", () => {
  const state = seeded()
  for (const [group, atoms] of Object.entries(recorded)) {
    const onboarding = Object.keys(atoms).filter((key) => key.includes("onboarding"))
    expect(onboarding.length).toBeGreaterThan(0)
    for (const key of onboarding) expect(Object.keys(state[group] ?? {})).toContain(key)
  }
})

test("the 26.1201 profile and unknown builds seed nothing, so the questionnaire shows", () => {
  for (const version of ["26.1201.41126", "26.1209.22211", "27.0.0", ""])
    expect(onboardedSeed(version)).toEqual({})
})

test("the seed without a version is the one of the newest known build", () => {
  expect(NEWEST_ONBOARDED_SEED).toEqual(onboardedSeed(VERSION))
})
