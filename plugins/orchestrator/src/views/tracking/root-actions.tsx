import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Button, cssVar, Dialog } from "@chatgpt-mod/ui"

import { Refinement, ScopeChanges } from "../../refinement/dialog.tsx"
import { outcomes, proposedNeed, isQuestion } from "../../refinement/guidance.ts"
import { type Item, type PanelProps, ticketLabel } from "../model.ts"
import { between, line } from "../presentation.tsx"
import { destination, Editor, useTicketDialog } from "./editor.tsx"
import { TicketFocus } from "./root-details.tsx"
import { Choose } from "./tickets.tsx"

export { useReply } from "../../refinement/reply.ts"

type Draft =
  | { mode: "choose" }
  | { mode: "new"; text: string }
  | { mode: "append"; text: string; ticket: TrackerTicket }

interface ActionsProps extends PanelProps {
  reply: string
  current: Item | undefined
  multiple: boolean
  open: (full: boolean) => void
}

interface DialogProps extends PanelProps {
  draft: Draft
  close: () => void
}

const DraftDialog = ({ board, view, draft, close }: DialogProps) => {
  const title =
    draft.mode === "append"
      ? "Compléter " + ticketLabel(draft.ticket)
      : draft.mode === "choose"
        ? "Choisir un ticket"
        : "Nouveau ticket"
  return (
    <Dialog
      width={740}
      open
      title={title}
      description={destination(view)}
      onOpenChange={close}
      dismissible={!view.busy}
    >
      {draft.mode === "choose" ? (
        <Choose board={board} view={view} batch={false} close={close} />
      ) : (
        <Editor
          board={board}
          view={view}
          close={close}
          proposal={draft.text}
          {...(draft.mode === "append" ? { initial: draft.ticket } : {})}
        />
      )}
    </Dialog>
  )
}

const divider = "1px solid " + cssVar("border")

const draftText = (text: string) => (isQuestion(text) ? "" : text)
const DraftActions = ({
  board,
  view,
  current,
  reply: original,
  show,
}: ActionsProps & { show: (draft: Draft) => void }) => {
  const ticket = current?.ticket
  const seed = proposedNeed(original)
  const reply = draftText(original)
  if (view.protectedSession?.status !== "guarded") return null
  return (
    <div role="group" aria-label="Rédaction de tickets" style={{ ...line, gap: 4 }}>
      <Button
        size="sm"
        variant={current ? "ghost" : "soft"}
        icon="plus"
        aria-haspopup="dialog"
        disabled={view.busy}
        onClick={() => {
          show({ mode: "new", text: reply })
        }}
      >
        {reply ? "Créer depuis la réponse" : "Nouveau ticket"}
      </Button>
      <Refinement
        board={board}
        view={view}
        seed={seed}
        origin={seed ? "Réponse de la racine" : "Saisie personnelle"}
        label={outcomes(seed).length > 1 ? "Découpage conseillé" : "Affiner un besoin"}
      />
      {reply && ticket?.state === "open" && ticket.version !== "" && (
        <Button
          size="sm"
          variant="ghost"
          aria-haspopup="dialog"
          disabled={view.busy}
          onClick={() => {
            show({ mode: "append", text: reply, ticket })
          }}
        >
          Ajouter au ticket
        </Button>
      )}
    </div>
  )
}

export const RootActions = (props: ActionsProps) => {
  const { board, view, current, multiple, open } = props
  const [draft, show, close] = useTicketDialog<Draft>({ board, view })
  return (
    <div
      style={{ maxHeight: "min(32vh, 280px)", overflowY: "auto", overscrollBehavior: "contain" }}
    >
      {(current !== undefined || multiple) && (
        <TicketFocus
          board={board}
          view={view}
          current={current}
          multiple={multiple}
          choose={() => {
            show({ mode: "choose" })
          }}
        />
      )}
      <ScopeChanges board={board} view={view} />
      <div style={{ ...between, borderTop: divider, padding: "6px 8px", gap: 4 }}>
        <DraftActions {...props} show={show} />
        <Button
          size="sm"
          variant="ghost"
          icon="board"
          style={{ marginInlineStart: "auto" }}
          onClick={() => {
            open(true)
          }}
        >
          Vue d’ensemble
        </Button>
      </div>
      {draft && <DraftDialog board={board} view={view} draft={draft} close={close} />}
    </div>
  )
}
