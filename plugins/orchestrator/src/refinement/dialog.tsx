import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Button, Dialog } from "@chatgpt-mod/ui"

import type { PanelProps } from "../views/model.ts"
import { ErrorMessage, secondary, stack } from "../views/presentation.tsx"
import { destination, Editor, useTicketDialog } from "../views/tracking/editor.tsx"
import { SheetForm } from "./created.tsx"
import { Exploration } from "./exploration.tsx"
import type { RefinementState } from "./state.ts"
import { openingSheet, useSheet } from "./use-sheet.ts"

interface Props extends PanelProps {
  ticket?: TrackerTicket
  seed?: string
  label?: string
  origin?: string
  /** A reply proposing a split. The sheet opens on its results. */
  proposal?: string
  /** Told when the sheet opens and closes, so that its trigger can stay mounted meanwhile. */
  onOpenChange?: (open: boolean) => void
}
interface Content extends PanelProps {
  chatId: string
  seed: RefinementState
  close: () => void
  proposal?: string | undefined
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

const Content = ({ board, view, seed, chatId, close, proposal }: Content) => {
  const { sheet, status, error, busy, write, setSheet, setStatus, setBatch, edit, review } =
    useSheet({ board, view }, chatId, seed, proposal)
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
      <SheetForm
        {...{ board, view, seed, state, busy, close }}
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
  proposal,
  onOpenChange,
}: Props) => {
  const [initial, open, dismiss] = useTicketDialog<RefinementState>({ board, view })
  const chatId = view.protectedSession?.chatId
  if (chatId === undefined || !board.createRefinement) return null
  const show = (value: RefinementState) => {
    open(value)
    onOpenChange?.(true)
  }
  const close = () => {
    dismiss()
    onOpenChange?.(false)
  }
  return (
    <>
      <Button
        size="sm"
        variant={proposal === undefined ? "ghost" : "solid"}
        color={proposal === undefined ? "secondary" : "primary"}
        aria-haspopup="dialog"
        disabled={view.busy}
        onClick={() => {
          show(openingSheet({ seed, origin, ticket, proposal }))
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
          <Content key={chatId} {...{ board, view, chatId, close, proposal }} seed={initial} />
        </Dialog>
      )}
    </>
  )
}
