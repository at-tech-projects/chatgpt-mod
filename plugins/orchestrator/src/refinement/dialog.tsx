import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Button, Dialog } from "@chatgpt-mod/ui"

import { itemsFor, ticketLabel, type PanelProps } from "../views/model.ts"
import { ErrorMessage, secondary, stack } from "../views/presentation.tsx"
import { destination, Editor, useTicketDialog } from "../views/tracking/editor.tsx"
import { questionsOf } from "../views/tracking/root-tickets.ts"
import { Exploration } from "./exploration.tsx"
import { Form } from "./form.tsx"
import { initialState, type RefinementState } from "./state.ts"
import { useSheet } from "./use-sheet.ts"

interface Props extends PanelProps {
  ticket?: TrackerTicket
  seed?: string
  label?: string
  origin?: string
}
interface Content extends PanelProps {
  chatId: string
  seed: RefinementState
  close: () => void
}
const Review = ({
  board,
  view,
  state,
  edit,
  close,
}: PanelProps & {
  state: RefinementState
  edit: NonNullable<ReturnType<typeof useSheet>["edit"]>
  close: () => void
}) => (
  <>
    {state.target && !edit.ticket && <p>Lien simple avec {state.target.title} à la création.</p>}
    <Editor
      view={view}
      close={close}
      proposal={edit.text}
      {...(edit.ticket ? { initial: edit.ticket } : {})}
      board={{
        ...board,
        create: (title, body, links) => {
          board.createRefinement?.(edit.revision, { input: { title, body }, links })
        },
        update: (input, links) => {
          board.createRefinement?.(edit.revision, { input, links })
        },
      }}
    />
  </>
)

const Content = ({ board, view, seed, chatId, close }: Content) => {
  const { sheet, status, error, busy, write, setSheet, setStatus, setBatch, edit, review } =
    useSheet({ board, view }, chatId, seed)
  if (!sheet) return <span>{error || "Chargement de la fiche…"}</span>
  const state = sheet.value
  if (edit) return <Review {...{ board, view, state, edit, close }} />
  return (
    <div style={stack}>
      <span style={secondary} role="status">
        {status || "Enregistrez avant de fermer pour retrouver vos changements."}
      </span>
      <ErrorMessage error={error || view.error} />
      <Exploration
        board={board}
        view={view}
        sheet={state}
        retain={(decisions) => {
          setSheet({ ...sheet, value: { ...state, decisions } })
          setStatus("")
        }}
      />
      <Form
        {...{ board, view, seed, state, busy }}
        change={(value) => {
          setSheet({ ...sheet, value })
          setStatus("")
        }}
        save={(value) => {
          write(value, value ? undefined : close)
        }}
        review={review}
        create={() => {
          write(state, (revision) => {
            setBatch(true)
            board.createRefinement?.(revision)
          })
        }}
      />
    </div>
  )
}

export const Refinement = ({
  board,
  view,
  ticket,
  seed = "",
  label = "Affiner un besoin",
  origin,
}: Props) => {
  const [initial, show, close] = useTicketDialog<RefinementState>({ board, view })
  const chatId = view.protectedSession?.chatId
  if (chatId === undefined || !board.createRefinement) return null
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-haspopup="dialog"
        disabled={view.busy}
        onClick={() => {
          show(
            initialState(
              seed,
              origin ?? (ticket ? "Ticket · " + ticket.title : "Saisie personnelle"),
              ticket,
            ),
          )
        }}
      >
        {label}
      </Button>
      {initial && (
        <Dialog
          open
          width={720}
          title="Affiner un besoin"
          description={destination(view) + " · Aucun lancement automatique"}
          onOpenChange={close}
          dismissible={!view.busy}
        >
          <Content key={chatId} {...{ board, view, chatId, close }} seed={initial} />
        </Dialog>
      )}
    </>
  )
}

export const ScopeChanges = ({ board, view }: PanelProps) =>
  itemsFor(view).flatMap((item) => {
    const { ticket, progress } = item
    if (!ticket.version || ticket.version !== progress.ticketVersion || ticket.state !== "open")
      return []
    return questionsOf(item)
      .filter((q) => q.scopeChange)
      .map((q) => (
        <Refinement
          key={JSON.stringify([ticket.id, q.jobId, q.attempt])}
          board={board}
          view={view}
          ticket={ticket}
          seed={[q.question, q.context].filter(Boolean).join("\n\n")}
          origin={
            "Changement de périmètre · " +
            ticketLabel(ticket) +
            " · " +
            q.taskId +
            " · Passage " +
            String(q.attempt)
          }
          label={"Revoir le périmètre · " + ticketLabel(ticket)}
        />
      ))
  })
