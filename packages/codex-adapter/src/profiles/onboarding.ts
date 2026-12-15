import { newestProfile, selectProfile } from "../profiles.ts"

/**
 * Public subpath `@chatgpt-mod/codex-adapter/onboarding`, for the Playwright harness only
 * (docs/adr/0042). It gives the files that mark a fresh Codex home as past the first-run
 * questionnaire. A build whose profile does not know them gets none, and the questionnaire shows.
 */

/** Files for the build reporting `appVersion`. An unknown build gets those of the fallback profile. */
export const onboardedSeed = (appVersion: string): Readonly<Record<string, string>> =>
  selectProfile(appVersion).profile.onboarding?.files ?? {}

/** Files for the newest build family the adapter knows, when the app version is not read first. */
export const NEWEST_ONBOARDED_SEED: Readonly<Record<string, string>> =
  newestProfile.onboarding?.files ?? {}
