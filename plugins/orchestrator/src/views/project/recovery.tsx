import { Button, Dialog } from "@chatgpt-mod/ui"
import { useState } from "react"

import type { PanelProps } from "../model.ts"
import { line, stack } from "../presentation.tsx"

export const PendingSave = ({ board, view }: PanelProps) => {
  const [open, show] = useState(false)
  const pending = view.library?.book.pending
  if (!pending) return null
  const matches = view.tickets.filter(
    (t) => t.version !== "" && pending.title === t.title && (!pending.id || t.id === pending.id),
  )
  const [ticket] = matches
  const close = () => {
    show(false)
  }
  return (
    <div style={stack}>
      <span role="alert">
        Sauvegarde des liens en attente pour « {pending.title} ». Vérifiez la source avant de
        poursuivre.
      </span>
      <div style={line}>
        {ticket && matches.length === 1 && (
          <Button
            disabled={view.busy}
            onClick={() => {
              board.resolveSave?.(ticket)
            }}
          >
            Associer les liens et fichiers à ce ticket
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={view.busy}
          onClick={() => {
            show(true)
          }}
        >
          Abandonner la sauvegarde locale…
        </Button>
      </div>
      <Abandon open={open} board={board} close={close} />
    </div>
  )
}

const Abandon = ({
  board,
  open,
  close,
}: Pick<PanelProps, "board"> & { open: boolean; close: () => void }) => (
  <Dialog open={open} onOpenChange={close} title="Abandonner les liens en attente ?">
    <p>
      Cette action oublie les relations et pièces jointes en attente. Le ticket de la source reste
      intact. Vérifiez ses prérequis avant de le lancer.
    </p>
    <div style={line}>
      <Button onClick={close}>Annuler</Button>
      <Button
        color="danger"
        onClick={() => {
          board.resolveSave?.(null)
          close()
        }}
      >
        Abandonner
      </Button>
    </div>
  </Dialog>
)
