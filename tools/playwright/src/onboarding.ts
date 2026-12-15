import { NEWEST_ONBOARDED_SEED, type OnboardedSeed } from "@chatgpt-mod/codex-adapter/onboarding"

/** Build of the running copy, as the host diagnostics report it. */
export interface HostBuild {
  readonly appVersion: string
  /** Adapter profile chosen for this build. */
  readonly profile: string
  /** The profile was verified against this exact version. */
  readonly exact: boolean
}

/** What a run asks of the Codex home that concerns the first-run questionnaire. */
export interface OnboardingRequest {
  /** Show the questionnaire instead of skipping it. */
  readonly onboarding?: boolean | undefined
  /** Files of the scenario, which win over the harness's own. */
  readonly seed?: Readonly<Record<string, string>> | undefined
}

/**
 * Onboarding files of `seed` the harness writes for `request`: none when the questionnaire is
 * shown on purpose, and none the scenario's own seed replaces.
 */
export const onboardingFiles = (
  request: OnboardingRequest,
  seed: OnboardedSeed = NEWEST_ONBOARDED_SEED,
): Readonly<Record<string, string>> =>
  request.onboarding === true
    ? {}
    : Object.fromEntries(
        Object.entries(seed.files).filter(([name]) => !Object.hasOwn(request.seed ?? {}, name)),
      )

/**
 * Warning for a copy that does not run the build whose onboarding state was seeded, or undefined.
 * The seed comes from the newest family the adapter knows (docs/adr/0042). On another build the
 * first-run questionnaire may cover the window, and every surface then times out. `build` is
 * undefined when the diagnostics could not be read. A run that writes none of the adapter's
 * onboarding files gets no warning: the scenario chose what the questionnaire does.
 */
export const onboardingWarning = (
  build: HostBuild | undefined,
  request: OnboardingRequest,
  seed: OnboardedSeed = NEWEST_ONBOARDED_SEED,
): string | undefined => {
  if (Object.keys(onboardingFiles(request, seed)).length === 0) return undefined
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
