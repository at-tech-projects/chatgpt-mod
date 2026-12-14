import { openAgentEvidence, openAgentWorktrees } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { openBatch } from "../batch/batch.ts"
import type { TrackingView } from "./board.ts"
import type { dataSource, State } from "./data.ts"
import type { Location } from "./tracking.ts"

export const openResources = (
  state: State,
  scope: { chatId: string; projectId: string },
  released: () => void,
) =>
  Effect.gen(function* () {
    const evidence = yield* openAgentEvidence(scope)
    const trees = yield* openAgentWorktrees(
      scope,
      (error) => {
        state.patch({ error: "Worktree conservé. Vérifiez les fichiers de l’agent. " + error })
      },
      released,
    )
    return { evidence, trees, onAssigned: state.progress }
  })

/** The batch of this chat with the project settings of the view, coordination model included. */
export const openBatchFor = (
  location: Location,
  chatId: string,
  view: TrackingView,
  resources: Effect.Success<ReturnType<typeof openResources>>,
  data: ReturnType<typeof dataSource>,
) =>
  Effect.gen(function* () {
    const { source, concurrency, specialists, approval, coordination = null } = view
    const inputs = { assertTickets: yield* data.validation, bases: yield* data.bases, coordination }
    return yield* openBatch(
      chatId,
      source,
      concurrency,
      { ...resources, ...inputs },
      location.projectId,
      specialists,
      approval,
    )
  })
