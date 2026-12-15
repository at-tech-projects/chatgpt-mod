import { expect, test } from "bun:test"

import { Schema } from "effect"

import { selectProfile } from "../../../src/profiles.ts"
import { NEWEST_ONBOARDED_SEED } from "../../../src/profiles/onboarding.ts"

const STATE_FILE = ".codex-global-state.json"
const VERSION = "26.1209.22210"

/** Atom groups of the state file, each mapping atom names to values. */
const Atoms = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Unknown))
const decodeAtoms = Schema.decodeUnknownSync(Schema.fromJsonString(Atoms))

/**
 * The reduced seed recorded from a 26.1209 profile after the questionnaire: the onboarding atoms
 * of its .codex-global-state.json, nothing else. Its content equals the seed, so these tests only
 * guard against an accidental edit of either file. They prove nothing about a newer build.
 *
 * To record it on a new build: launch a disposable copy that shows the questionnaire (desktop
 * option onboarding: true, or launch --dev --automation without this file), complete it, then copy
 * the onboarding atoms of electron-persisted-atom-state and electron-owner-atoms:* from the
 * .codex-global-state.json of the run's Codex home into test/fixtures/<build>/onboarded-state.json,
 * before stop --run removes the run.
 */
const recorded = decodeAtoms(
  await Bun.file(new URL("../../fixtures/26-1209/onboarded-state.json", import.meta.url)).text(),
)

const seeded = () => {
  const text = NEWEST_ONBOARDED_SEED.files[STATE_FILE]
  expect(text).toBeString()
  return decodeAtoms(text)
}

test("every build is seeded with the state of the newest known family, 26.1209", () => {
  const { profile, exact } = selectProfile(VERSION)
  expect(exact).toBeTrue()
  expect(NEWEST_ONBOARDED_SEED.profile).toBe(profile.name)
  expect(NEWEST_ONBOARDED_SEED.files).toBe(profile.onboarding?.files ?? {})
})

test("the 26.1209 seed writes only atoms recorded on that build, with their recorded values", () => {
  expect(Object.keys(NEWEST_ONBOARDED_SEED.files)).toEqual([STATE_FILE])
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
