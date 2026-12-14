import { Refinement, ScopeChanges } from "../../refinement/dialog.tsx"
import { proposedNeed } from "../../refinement/guidance.ts"
import { useReply } from "../../refinement/reply.ts"
import { CompactionAction } from "../compaction-action.tsx"
import type { PanelProps } from "../model.ts"
import { line } from "../presentation.tsx"
import { NativeRequests } from "./native-requests.tsx"
import { Questions } from "./questions.tsx"
const FromDiscussion = ({ board, view, chatId }: PanelProps & { chatId: string }) => {
  const seed = proposedNeed(useReply(chatId))
  return (
    <Refinement
      board={board}
      view={view}
      seed={seed}
      origin={seed ? "Réponse de la racine" : "Saisie personnelle"}
    />
  )
}
export const Interventions = ({ board, view }: PanelProps) => (
  <>
    <CompactionAction board={board} view={view} />
    <Questions board={board} view={view} />
    <NativeRequests board={board} view={view} />
    <div style={line}>
      {view.protectedSession?.status === "guarded" && board.createRefinement ? (
        <FromDiscussion board={board} view={view} chatId={view.protectedSession.chatId} />
      ) : (
        <Refinement board={board} view={view} />
      )}
      <ScopeChanges board={board} view={view} />
    </div>
  </>
)
