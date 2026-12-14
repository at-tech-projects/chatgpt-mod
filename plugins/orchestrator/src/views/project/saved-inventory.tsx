import { useReadable } from "@chatgpt-mod/sdk"
import { Button, cssVar, Dialog } from "@chatgpt-mod/ui"
import { useState } from "react"

import type { Board, SaveRow } from "../../tracking/board.ts"
import type { Hub } from "../../tracking/hub.ts"
import { ticketLabel } from "../model.ts"
import { line, secondary, stack } from "../presentation.tsx"
import { describeSave, SavedDiff, useSavedView } from "../tracking/saves.tsx"

interface Entry {
  readonly ticketId: string
  readonly label: string
  readonly save: SaveRow
}

const Removal = ({
  board,
  entry,
  close,
}: {
  readonly board: Board
  readonly entry: Entry | null
  readonly close: () => void
}) => (
  <Dialog
    open={entry !== null}
    title="Supprimer cette sauvegarde ?"
    description={entry?.label}
    onOpenChange={close}
  >
    <p>{entry && describeSave(entry.save)}</p>
    <p>
      La référence de la sauvegarde est retirée du dépôt. Les fichiers qui n’existent que dans cette
      sauvegarde ne pourront plus être repris. La branche du ticket et ses commits ne changent pas.
    </p>
    <div style={line}>
      <Button onClick={close}>Annuler</Button>
      <Button
        color="danger"
        onClick={() => {
          if (entry) board.act(entry.ticketId, "dropSaved", entry.save.revision)
          close()
        }}
      >
        Supprimer la sauvegarde
      </Button>
    </div>
  </Dialog>
)

const Viewer = ({
  board,
  entry,
  close,
}: {
  readonly board: Board
  readonly entry: Entry | null
  readonly close: () => void
}) => {
  const diff = useSavedView(board, entry?.ticketId ?? "", entry?.save.revision)
  return (
    <Dialog
      open={entry !== null}
      title="Modifications conservées"
      description={entry?.label}
      onOpenChange={close}
    >
      <SavedDiff {...diff} />
    </Dialog>
  )
}

const EntryRow = ({
  entry,
  busy,
  view,
  remove,
}: {
  readonly entry: Entry
  readonly busy: boolean
  readonly view: (entry: Entry) => void
  readonly remove: (entry: Entry) => void
}) => (
  <div
    style={{ ...stack, gap: 5, borderBottom: "1px solid " + cssVar("border"), paddingBottom: 12 }}
  >
    <b>{entry.label}</b>
    <div>{describeSave(entry.save)}</div>
    <div style={line}>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          view(entry)
        }}
      >
        Voir les modifications
      </Button>
      <Button
        size="sm"
        disabled={busy}
        onClick={() => {
          remove(entry)
        }}
      >
        Supprimer
      </Button>
    </div>
  </div>
)

// Saves of the tickets of one chat whose tracking is open in this window.
const ChatSaves = ({ board }: { readonly board: Board }) => {
  const view = useReadable(board.view)
  const [viewing, setViewing] = useState<Entry | null>(null)
  const [removing, setRemoving] = useState<Entry | null>(null)
  const entries = view.progress.flatMap((row) => {
    const ticket = view.tickets.find((item) => item.id === row.id)
    const label = ticket ? ticketLabel(ticket) : (row.originalTitle ?? row.id)
    return (row.saves ?? []).map((save) => ({ ticketId: row.id, label, save }))
  })
  if (entries.length === 0) return null
  return (
    <>
      {entries.map((entry) => (
        <EntryRow
          key={entry.save.revision}
          entry={entry}
          busy={view.busy}
          view={setViewing}
          remove={setRemoving}
        />
      ))}
      <Viewer
        board={board}
        entry={viewing}
        close={() => {
          setViewing(null)
        }}
      />
      <Removal
        board={board}
        entry={removing}
        close={() => {
          setRemoving(null)
        }}
      />
    </>
  )
}

/** Saved changes of the project's tickets, from the chats whose tracking is open. */
export const SavedInventory = ({
  hub,
  ids,
}: {
  readonly hub: Hub
  readonly ids: readonly string[]
}) => {
  const boards = useReadable(hub.boards)
  const open = ids.flatMap((id) => {
    const monitor = boards.get(id)
    return monitor ? [{ id, board: monitor.board }] : []
  })
  return (
    <section aria-label="Modifications conservées" style={{ ...stack, gap: 8 }}>
      <b>Modifications conservées</b>
      <div style={secondary}>
        Sauvegardes des tentatives, pour les sessions dont le suivi est ouvert dans cette fenêtre.
        Rien n’est supprimé sans votre confirmation.
      </div>
      {open.map(({ id, board }) => (
        <ChatSaves key={id} board={board} />
      ))}
    </section>
  )
}
