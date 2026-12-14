import { useReadable } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"

import { canDelegate } from "../tracking/board.ts"
import { compactionControl } from "../tracking/checkpoint.ts"
import type { PanelProps } from "./model.ts"
import { line, muted } from "./presentation.tsx"

const messages = {
  idle: "",
  queued: "Compactage en attente du repos et de la sauvegarde.",
  pending: "Compactage en attente de confirmation du moteur.",
  confirmed: "Compactage confirmé par le moteur.",
  failed: "Compactage non envoyé. Vérifiez le suivi et les sauvegardes du projet.",
}

export const CompactionAction = ({ board, view }: PanelProps) => {
  const control = compactionControl(board)
  const phase = useReadable(control.phase)
  if (phase === "unavailable" || !canDelegate(view.protectedSession)) return null
  const manual = view.compaction === "suggest"
  if (!manual && phase === "idle") return null
  return (
    <div style={{ ...line, color: muted }}>
      {manual && (
        <Button
          variant="outline"
          size="sm"
          disabled={view.busy || view.error !== "" || phase === "queued" || phase === "pending"}
          onClick={() => control.request?.({ source: view.source })}
        >
          Compacter le contexte
        </Button>
      )}
      {messages[phase] && <span role="status">{messages[phase]}</span>}
    </div>
  )
}
