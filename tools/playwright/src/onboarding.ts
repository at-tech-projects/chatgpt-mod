import { NEWEST_ONBOARDED_SEED } from "@chatgpt-mod/codex-adapter/onboarding"

/**
 * First-run state that skips the onboarding questionnaire of a fresh profile, as seed files of its
 * Codex home. The adapter's profile of the newest known build provides them (docs/adr/0042).
 */
export const ONBOARDED_STATE = NEWEST_ONBOARDED_SEED
