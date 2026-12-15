import { onboarding26_1209 } from "./profiles/26-1209/onboarding.ts"

/**
 * Public subpath `@chatgpt-mod/codex-adapter/onboarding`, for the Playwright harness only
 * (docs/adr/0042). It gives the files that mark a fresh Codex home as past the first-run
 * questionnaire. The harness writes them before the copy runs, so it cannot pick them by the
 * version of the copy: it always seeds those of the newest build family the adapter knows. On
 * another build the keys may differ, and the questionnaire may show.
 *
 * The Playwright runner loads this module: it imports the onboarding data of one family and never
 * profiles.ts, which would bring every profile, the SDK, the UI kit and React. The adapter test
 * checks that it matches the profile of that family.
 */

export interface OnboardedSeed {
  /** Name of the adapter profile whose onboarding state this is, as diagnostics report it. */
  readonly profile: string
  /** File name in the Codex home → content. */
  readonly files: Readonly<Record<string, string>>
}

/** Onboarding state of the newest build family the adapter knows, seeded for every build. */
export const NEWEST_ONBOARDED_SEED: OnboardedSeed = {
  profile: "26.1209.22210",
  files: onboarding26_1209.files,
}
