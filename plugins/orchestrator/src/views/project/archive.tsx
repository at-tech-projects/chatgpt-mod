import { Button, IconButton, Dialog } from "@chatgpt-mod/ui"
import { useState, useEffect } from "react"

import { meta, running } from "../../project/catalog.ts"
import type { Item, PanelProps } from "../model.ts"
import { line } from "../presentation.tsx"
type Props = PanelProps &
  Pick<Item, "ticket"> & { editing?: boolean; disabled?: boolean; onArchived?: () => void }
export const Archive = ({
  board,
  view,
  ticket,
  editing = false,
  disabled = false,
  onArchived,
}: Props) => {
  const hidden = view.library !== undefined && meta(view.library.book, ticket.id)?.hidden === true
  useEffect(() => {
    if (hidden) onArchived?.()
  }, [hidden, onArchived])
  const [confirm, show] = useState(false)
  if (!board.archive || !view.library || !ticket.version) return null
  const inUse =
    running(view.library, ticket.id) ||
    view.progress.some((row) => row.id === ticket.id && !["cancelled", "done"].includes(row.state))
  const act = () => {
    if (board.view.get() !== view) return
    board.archive?.(ticket, !hidden)
    show(false)
  }
  return (
    <>
      <Trigger {...{ hidden, editing, disabled, view, inUse, act, show }} />
      <ArchivePrompt {...{ ticket, confirm, show, view, inUse, act }} />
    </>
  )
}

type TriggerProps = {
  hidden: boolean
  editing: boolean
  disabled: boolean
  inUse: boolean
  act: () => void
  show: (v: boolean) => void
  view: PanelProps["view"]
}
const Trigger = ({ hidden, editing, disabled, view, inUse, act, show }: TriggerProps) => (
  <>
    {hidden ? (
      <Button disabled={view.busy} onClick={act}>
        Restaurer
      </Button>
    ) : editing ? (
      <Button
        color="danger"
        variant="ghost"
        icon="trash"
        disabled={disabled || view.busy || inUse}
        title={inUse ? "Arrêtez le travail avant de retirer ce ticket." : "Retirer du suivi"}
        onClick={() => {
          show(true)
        }}
      >
        Retirer du suivi
      </Button>
    ) : (
      <IconButton
        color="danger"
        label="Retirer du suivi"
        icon="trash"
        disabled={view.busy || inUse}
        onClick={() => {
          show(true)
        }}
      />
    )}
  </>
)
const ArchivePrompt = ({
  ticket,
  confirm,
  show,
  view,
  inUse,
  act,
}: Pick<Item, "ticket"> &
  Pick<PanelProps, "view"> & {
    confirm: boolean
    show: (v: boolean) => void
    inUse: boolean
    act: () => void
  }) => (
  <Dialog
    open={confirm}
    onOpenChange={() => {
      show(false)
    }}
    title="Retirer du suivi ?"
    description={ticket.title}
  >
    <p>
      Les modifications non enregistrées seront perdues. Le ticket et ses liens restent dans la
      source ou le profil local. Vous pourrez le restaurer depuis les archives du projet.
    </p>
    <div style={{ ...line, justifyContent: "end" }}>
      <Button
        variant="ghost"
        onClick={() => {
          show(false)
        }}
      >
        Annuler
      </Button>
      <Button color="danger" variant="solid" disabled={inUse || view.busy} onClick={act}>
        Retirer
      </Button>
    </div>
  </Dialog>
)
