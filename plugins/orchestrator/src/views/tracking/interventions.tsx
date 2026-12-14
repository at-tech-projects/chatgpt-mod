import { Refinement, ScopeChanges } from "../../refinement/dialog.tsx"
import { CompactionAction } from "../compaction-action.tsx"
import type { PanelProps } from "../model.ts"
import { line } from "../presentation.tsx"
import { NativeRequests } from "./native-requests.tsx"
import { Questions } from "./questions.tsx"
export const Interventions = ({ board, view }: PanelProps) => (
  <>
    <CompactionAction board={board} view={view} />
    <Questions board={board} view={view} />
    <NativeRequests board={board} view={view} />
    <div style={line}>
      <Refinement board={board} view={view} />
      <ScopeChanges board={board} view={view} />
    </div>
  </>
)
