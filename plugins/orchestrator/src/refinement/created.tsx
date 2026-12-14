import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { useState } from "react"

import { acceptsLaunch } from "../tracking/board.ts"
import {
  blockReason,
  canStart,
  countLabel,
  executionBlock,
  itemsFor,
  type PanelProps,
  ticketNumber,
} from "../views/model.ts"
import { line, secondary, stack } from "../views/presentation.tsx"
import { launchBlock, startable } from "../views/tracking/launch-ready.tsx"
import { Form } from "./form.tsx"
import { finished } from "./suggest.ts"
import type { Fields } from "./use-sheet.ts"

interface Props extends Fields {
  close: () => void
  /** Shows the results again, for example to create a row left aside. */
  reopen: () => void
}

const createdParts = ({ state }: Pick<Fields, "state">) =>
  state.parts.flatMap((part) => (part.createdId === null ? [] : [{ ...part, id: part.createdId }]))

// Created tickets whose prerequisites are done and that nothing started yet.
const readyAmong = (view: PanelProps["view"], ids: ReadonlySet<string>) =>
  startable(view).filter(
    (item) => ids.has(item.ticket.id) && blockReason(view, item.ticket.id) === "",
  )

const statusOf = (view: PanelProps["view"], id: string) => {
  const item = itemsFor(view).find((entry) => entry.ticket.id === id)
  if (item === undefined) return "Ticket à actualiser"
  return blockReason(view, id) || (canStart(item) ? "Prêt à lancer" : "Déjà suivi")
}

const CreatedList = ({ view, state }: Pick<Fields, "view" | "state">) => (
  <ul style={{ margin: 0, paddingInlineStart: 18, display: "grid", gap: 4 }}>
    {createdParts({ state }).map((part) => (
      <li key={part.id}>
        {ticketNumber(part.id)} · {part.title.trim()}
        <span style={secondary}> · {statusOf(view, part.id)}</span>
      </li>
    ))}
  </ul>
)

const Launch = ({
  board,
  view,
  busy,
  ids,
  leave,
}: Props & { ids: string[]; leave: () => void }) => {
  const reason = launchBlock(view)
  return (
    <Button
      color="primary"
      variant="solid"
      icon="play"
      title={reason || undefined}
      disabled={busy || reason !== "" || !acceptsLaunch(view)}
      onClick={() => {
        if (board.view.get() !== view) return
        board.startBatch(ids)
        leave()
      }}
    >
      Lancer les tickets prêts ({String(ids.length)})
    </Button>
  )
}

/**
 * The end of a split: what was created, what can start now, and one click to go on. Nothing
 * starts without the person's click. Closing selects the first ticket ready to start.
 */
const Created = (props: Props) => {
  const { board, view, state, busy, close, reopen } = props
  const parts = createdParts(props)
  const ready = readyAmong(view, new Set(parts.map((part) => part.id))).map(
    (item) => item.ticket.id,
  )
  const first = ready[0] ?? parts[0]?.id
  const leave = () => {
    if (first !== undefined && board.view.get() === view) board.select(first)
    close()
  }
  const launchable = board.projectOnly !== true && executionBlock(view) === "" && ready.length > 0
  return (
    <section aria-label="Tickets créés" style={stack}>
      <strong role="status">{countLabel(parts.length, "ticket créé", "tickets créés")}</strong>
      <CreatedList view={view} state={state} />
      <span style={secondary}>
        {ready.length > 0
          ? "Les tickets prêts attendent votre lancement. Les autres pourront être lancés quand leurs prérequis seront terminés."
          : "Aucun ticket ne part sans votre lancement."}
      </span>
      <div style={line}>
        {launchable && <Launch {...props} ids={ready} leave={leave} />}
        <Button
          color={launchable ? "secondary" : "primary"}
          variant={launchable ? "soft" : "solid"}
          disabled={busy}
          onClick={leave}
        >
          Fermer
        </Button>
        {state.parts.some((part) => part.createdId === null) && (
          <Button variant="ghost" disabled={busy} onClick={reopen}>
            Revoir les résultats non créés
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            // Only the local summary goes. The created tickets and their links stay.
            props.save(null)
          }}
        >
          Commencer une autre fiche
        </Button>
      </div>
    </section>
  )
}

interface SheetProps extends Fields {
  seed: Fields["state"]
  create: () => void
  review: (ticket?: TrackerTicket) => void
  close: () => void
}

/** The sheet, or the summary of the tickets it created. */
export const SheetForm = (props: SheetProps) => {
  // Reopening the results concerns one conversion. A later conversion shows its own summary.
  const [revisit, setRevisit] = useState<string>()
  const { state } = props
  if (finished(state) && state.parts.length > 0 && revisit !== state.conversion?.id)
    return (
      <Created
        {...props}
        reopen={() => {
          setRevisit(state.conversion?.id)
        }}
      />
    )
  return <Form {...props} />
}
