import { Button } from "@chatgpt-mod/ui"

import { prerequisites } from "../../project/catalog.ts"
import { acceptsLaunch, launchPending } from "../../tracking/board.ts"
import { blockReason, canStart, executionBlock, itemsFor, type PanelProps } from "../model.ts"

export const launchBlock = (view: PanelProps["view"]) =>
  view.protectedSession?.coordinationAvailable === false
    ? "Actualisez la liste des modèles."
    : executionBlock(view)

/** Open tickets never launched and not already requested. Prerequisites can still block them. */
export const startable = (view: PanelProps["view"]) =>
  itemsFor(view).filter((item) => canStart(item) && !launchPending(view, item.ticket.id))

// Number of tickets waiting, even indirectly, for this one.
const waiting = (view: PanelProps["view"], id: string) => {
  const book = view.library?.book
  if (!book) return 0
  return book.entries.filter((entry) => prerequisites(book, entry.id).includes(id)).length
}

/** Startable tickets whose prerequisites are done. Tickets that others wait for come first. */
const readyTickets = (view: PanelProps["view"]) =>
  startable(view)
    .filter((item) => blockReason(view, item.ticket.id) === "")
    .map((item) => ({ item, waiting: waiting(view, item.ticket.id) }))
    .toSorted((a, b) => b.waiting - a.waiting)
    .map(({ item }) => item)

/**
 * Start every ready ticket in one request. The project's simultaneous tasks limit the agents at
 * work. The other tickets wait for a place. Each ticket keeps its own approval.
 */
export const LaunchReady = ({ board, view }: PanelProps) => {
  const ready = readyTickets(view)
  // Without a confirmed guard, the ticket controls already explain why nothing can start.
  if (board.projectOnly === true || ready.length < 2 || executionBlock(view) !== "") return null
  const reason = launchBlock(view)
  return (
    <Button
      size="sm"
      variant="soft"
      icon="play"
      title={reason || undefined}
      disabled={reason !== "" || !acceptsLaunch(view)}
      onClick={() => {
        if (board.view.get() !== view) return
        board.startBatch(ready.map((item) => item.ticket.id))
      }}
    >
      Lancer les tickets prêts ({String(ready.length)})
    </Button>
  )
}
