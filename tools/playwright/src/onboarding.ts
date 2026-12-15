import { NEWEST_ONBOARDED_SEED, type OnboardedSeed } from "@chatgpt-mod/codex-adapter/onboarding"

/** Build of the running copy, as the host diagnostics report it. */
export interface HostBuild {
  readonly appVersion: string
  /** Adapter profile chosen for this build. */
  readonly profile: string
  /** The profile was verified against this exact version. */
  readonly exact: boolean
}

/**
 * Warning for a copy that does not run the build whose onboarding state was seeded, or undefined.
 * The seed comes from the newest family the adapter knows (docs/adr/0042). On another build the
 * first-run questionnaire may cover the window, and every surface then times out. `build` is
 * undefined when the diagnostics could not be read.
 */
export const onboardingWarning = (
  build: HostBuild | undefined,
  seed: OnboardedSeed = NEWEST_ONBOARDED_SEED,
): string | undefined => {
  if (build?.exact === true && build.profile === seed.profile) return undefined
  return (
    "build " +
    (build?.appVersion ?? "unknown") +
    " is not an exact match of the adapter profile " +
    seed.profile +
    ", whose onboarding state was seeded. If the first-run questionnaire covers the window," +
    " surfaces time out: give the profile of this build its onboarding state" +
    " (packages/codex-adapter/src/profiles, docs/adr/0042)."
  )
}
