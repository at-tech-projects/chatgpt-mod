/**
 * First-run state that skips the onboarding questionnaire of a fresh profile. The app reads this
 * file from its Codex home at startup. The keys come from build 26.1209 and may change with
 * another version (docs/specs/patcher.md, seed files).
 */
export const ONBOARDED_STATE = {
  ".codex-global-state.json": JSON.stringify(
    {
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
    },
    null,
    2,
  ),
} as const
