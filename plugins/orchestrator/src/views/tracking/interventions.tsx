import { Refinement } from "../../refinement/dialog.tsx"
import { proposedNeed } from "../../refinement/guidance.ts"
import { ProposedSplit } from "../../refinement/proposed.tsx"
import { useReply } from "../../refinement/reply.ts"
import { ScopeChanges } from "../../refinement/scope-changes.tsx"
import { CompactionAction } from "../compaction-action.tsx"
import type { PanelProps } from "../model.ts"
import { line } from "../presentation.tsx"
import { NativeRequests } from "./native-requests.tsx"
import { Questions } from "./questions.tsx"
const FromDiscussion = ({ board, view, chatId }: PanelProps & { chatId: string }) => {
  const seed = proposedNeed(useReply(chatId))
  return (
    <>
      <ProposedSplit board={board} view={view} chatId={chatId} reply={seed} />
      <div style={line}>
        <Refinement
          board={board}
          view={view}
          seed={seed}
          origin={seed ? "Réponse de la racine" : "Saisie personnelle"}
        />
        <ScopeChanges board={board} view={view} />
      </div>
    </>
  )
}
export const Interventions = ({ board, view }: PanelProps) => (
  <>
    <CompactionAction board={board} view={view} />
    <Questions board={board} view={view} />
    <NativeRequests board={board} view={view} />
    {view.protectedSession?.status === "guarded" && board.createRefinement ? (
      <FromDiscussion board={board} view={view} chatId={view.protectedSession.chatId} />
    ) : (
      <div style={line}>
        <Refinement board={board} view={view} />
        <ScopeChanges board={board} view={view} />
      </div>
    )}
  </>
)
