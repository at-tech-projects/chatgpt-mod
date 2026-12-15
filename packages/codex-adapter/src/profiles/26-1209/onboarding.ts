import type { OnboardingProfile } from "../../profiles.ts"

/**
 * Onboarding atoms of a profile that completed the first-run questionnaire on this build, read from
 * its .codex-global-state.json (contract: test/fixtures/26-1209/onboarded-state.json).
 */
const ONBOARDED_ATOMS = {
  "electron-persisted-atom-state": {
    "electron:onboarding-projectless-completed": true,
    last_completed_onboarding: 1_797_277_766,
  },
  "electron-owner-atoms:signed-out": {
    "electron:conversational-onboarding-workflow": {
      declinedTasks: [],
      phase: "role",
      selectedRole: null,
      selectedTask: null,
      permissionStatus: "not-requested",
    },
    "electron:onboarding-hide-first-new-thread-promos": true,
    "electron:onboarding-primary-runtime-install-ready": true,
    "electron:onboarding-welcome-v2-role-state": {
      completedConversationalOnboarding: true,
      completedConversationalOnboardingTaskId: null,
      completedConversationalOnboardingTaskSnapshot: null,
      conversationalOnboardingSkipped: true,
      onboardingCreditRewardWarningShown: false,
      roles: ["engineering"],
      personalizedSuggestionsEnabled: true,
      workMode: "coding",
    },
  },
}

/** The app reads this file from its Codex home at startup. */
export const onboarding26_1209: OnboardingProfile = {
  files: { ".codex-global-state.json": JSON.stringify(ONBOARDED_ATOMS, null, 2) },
}
