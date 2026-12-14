import { Button } from "@chatgpt-mod/ui"

import type { TicketProgress } from "../../tracking/board.ts"
import { ErrorMessage, line, stack } from "../presentation.tsx"
import { reviewedHead, type ControlsProps } from "./action-options.ts"

type Integration = NonNullable<TicketProgress["integrated"]>

export const IntegratedStatus = ({ integration }: { readonly integration: Integration }) => (
  <span role="status">
    Intégré dans {integration.branch} · {integration.head.slice(0, 7)}
  </span>
)

type Shelf = NonNullable<TicketProgress["shelved"]>

export const ShelfNote = ({ shelf }: { readonly shelf: Shelf }) => (
  <span role="note">
    {"Modifications sans commit de la tentative " +
      String(shelf.attempt) +
      " conservées · " +
      shelf.revision.slice(0, 7) +
      " · " +
      String(shelf.total) +
      (shelf.total > 1 ? " fichiers" : " fichier") +
      ". Le prochain développement les reprend."}
  </span>
)

// The host refuses a dirty main checkout or a diverged branch without changing anything.
export const IntegrationPrompt = (
  props: ControlsProps & { readonly reason: string; readonly close: () => void },
) => {
  const { board, view, ticket, progress, reason, close } = props
  const revision = reviewedHead(progress)
  const disabled = view.busy || reason !== "" || revision === undefined
  const confirm = () => {
    if (disabled || board.view.get() !== view) return
    board.act(ticket.id, "integrate")
    close()
  }
  return (
    <div style={{ ...stack, overflowWrap: "anywhere" }}>
      <span>
        Avancer la branche extraite dans la copie principale jusqu’à la révision revue{" "}
        {revision?.slice(0, 7)} ? La copie principale doit être propre. Rien n’est poussé vers un
        dépôt distant.
      </span>
      <ErrorMessage error={reason} />
      <div style={{ ...line, justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={close}>
          Annuler
        </Button>
        <Button color="primary" variant="solid" onClick={confirm} disabled={disabled}>
          Confirmer l’intégration
        </Button>
      </div>
    </div>
  )
}
