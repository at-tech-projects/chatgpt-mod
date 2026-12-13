import { Button } from "@chatgpt-mod/ui"

import { complete, blank, meta, type Links, type Catalog } from "../../project/catalog.ts"
import { blockReason, type Item, type PanelProps, ticketLabel } from "../model.ts"
import { stack } from "../presentation.tsx"
import { Files } from "./files.tsx"

export { Relations } from "./relation-fields.tsx"

export { Archive } from "./archive.tsx"
type Refs = PanelProps & Item & { visit?: (id: string) => void }
const references = (book: Catalog, links: Links, id: string) => {
  const groups = [
    [
      "Parent",
      links.parent === null || links.dependencies.includes(links.parent) ? [] : [links.parent],
    ],
    ["Sous-tickets", book.entries.filter((e) => e.links.parent === id).map((e) => e.id)],
    [
      links.parent !== null && links.dependencies.includes(links.parent)
        ? "Prérequis (dont le parent)"
        : "Prérequis",
      links.dependencies,
    ],
    ["Bloque", book.entries.filter((e) => e.links.dependencies.includes(id)).map((e) => e.id)],
    [
      "Tickets liés",
      [
        ...new Set([
          ...links.related,
          ...book.entries.filter((e) => e.links.related.includes(id)).map((e) => e.id),
        ]),
      ],
    ],
  ] as const
  return groups
}
const LinkRow = ({ view, board, visit, id }: PanelProps & { visit: Refs["visit"]; id: string }) => {
  const item = view.tickets.find((t) => t.id === id)
  const lib = view.library
  const hidden = lib !== undefined && meta(lib.book, id)?.hidden === true
  const done = item !== undefined && lib !== undefined && complete(lib.history, item)
  const select = visit ?? board.select
  return (
    <Button
      disabled={!item || (!visit && hidden)}
      variant="ghost"
      trailingIcon="chevron-right"
      style={{ height: "auto", whiteSpace: "normal", justifyContent: "start", textAlign: "left" }}
      onClick={() => {
        select(id)
      }}
    >
      {item ? ticketLabel(item) : "Ticket hors liste"}
      {hidden ? " · Archivé" : ""}
      {done ? " · Terminé" : ""}
    </Button>
  )
}
export const LinkedTickets = ({ view, board, ticket, visit }: Refs) => {
  const library = view.library
  if (!library) return null
  const { book } = library
  const record = meta(book, ticket.id)
  const links = record?.links ?? blank
  const groups = references(book, links, ticket.id)
  const reason = blockReason(view, ticket.id)
  return (
    <>
      {reason && <div role="status">{reason}</div>}
      {groups.map(
        ([label, ids]) =>
          ids.length > 0 && (
            <div key={label} style={stack}>
              <strong>{label}</strong>
              {ids.map((id) => (
                <LinkRow key={id} {...{ view, board, visit, id }} />
              ))}
            </div>
          ),
      )}
      {links.files.length > 0 && <Files links={links} />}
    </>
  )
}
