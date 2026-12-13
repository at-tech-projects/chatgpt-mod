import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Button, IconButton, ListRow, SectionHeader, TextField } from "@chatgpt-mod/ui"
import { useMemo, useState } from "react"

import { type Links, meta } from "../../project/catalog.ts"
import type { TrackingView } from "../../tracking/board.ts"
import { ticketLabel, ticketNumber } from "../model.ts"
import { secondary, stack } from "../presentation.tsx"

interface Fields {
  links: Links
  change: (next: Links) => void
  view: TrackingView
  id: string
  disabled: boolean
  loadMore: () => void
}

const roles = [
  { key: "parent", label: "Parent", hint: "Regroupe ce ticket sous le ticket choisi." },
  { key: "dependencies", label: "Prérequis", hint: "À terminer avant de lancer ce ticket." },
  { key: "related", label: "Lien simple", hint: "Relie les deux tickets sans imposer d’ordre." },
] as const
type Role = (typeof roles)[number]["key"]

const targets = (links: Links, role: Role) => {
  if (role === "parent") return links.parent === null ? [] : [links.parent]
  return [...new Set(links[role])]
}

const fold = (text: string) => text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase()

const candidates = (tickets: readonly TrackerTicket[], id: string) => {
  const others = new Map<string, TrackerTicket>()
  for (const ticket of tickets) {
    if (ticket.id !== id && ticket.version !== "") others.set(ticket.id, ticket)
  }
  return others
}

type Candidates = ReturnType<typeof candidates>
const Existing = ({
  links,
  change,
  disabled,
  tickets,
}: Pick<Fields, "links" | "change" | "disabled"> & { tickets: Candidates }) =>
  roles.map(({ key, label }) => {
    const ids = targets(links, key)
    if (ids.length === 0) return null
    return (
      <div key={key}>
        <SectionHeader title={key === "related" ? "Liens simples" : label} />
        {ids.map((id) => {
          const ticket = tickets.get(id)
          const name = ticket ? ticketLabel(ticket) : "Ticket hors liste · " + ticketNumber(id)
          return (
            <ListRow
              key={id}
              density="compact"
              label={name}
              actions={
                <IconButton
                  size="xs"
                  icon="close"
                  label={"Retirer le " + label.toLowerCase() + " · " + name}
                  disabled={disabled}
                  onClick={() => {
                    if (key === "parent") change({ ...links, parent: null })
                    else change({ ...links, [key]: ids.filter((other) => other !== id) })
                  }}
                />
              }
            />
          )
        })}
      </div>
    )
  })

const RolePicker = ({
  ticket,
  fields: { links, view, id, disabled },
  add,
  back,
}: {
  ticket: TrackerTicket
  fields: Fields
  add: (links: Links) => void
  back: () => void
}) => {
  const reverse = view.library && meta(view.library.book, ticket.id)?.links.related.includes(id)
  return (
    <div>
      <ListRow
        emphasis
        label={"Rôle de " + ticketLabel(ticket)}
        actions={
          <Button size="xs" variant="ghost" disabled={disabled} onClick={back}>
            Changer de ticket
          </Button>
        }
      />
      {roles.map(({ key, label, hint }) => {
        const ids = targets(links, key)
        const exists = ids.includes(ticket.id) || (key === "related" && reverse === true)
        const replace = key === "parent" && links.parent !== null && !exists
        return (
          <ListRow
            key={key}
            label={replace ? "Remplacer le parent" : label}
            description={hint}
            meta={exists ? "Déjà lié" : undefined}
            disabled={disabled || exists}
            onClick={() => {
              if (key === "parent") add({ ...links, parent: ticket.id })
              else add({ ...links, [key]: [...ids, ticket.id] })
            }}
          />
        )
      })}
    </div>
  )
}

export const Relations = (fields: Fields) => {
  const { view, id, disabled, change, loadMore } = fields
  const [query, search] = useState("")
  const [selection, select] = useState<string | null>(null)
  const tickets = useMemo(() => candidates(view.tickets, id), [view.tickets, id])
  const selected = selection === null ? undefined : tickets.get(selection)
  const term = fold(query.trim())
  const back = () => {
    select(null)
  }
  const add = (links: Links) => {
    change(links)
    search("")
    back()
  }
  return (
    <div style={{ ...stack, gap: 6 }}>
      <strong>Relations</strong>
      {selected ? (
        <RolePicker ticket={selected} {...{ fields, add, back }} />
      ) : (
        <>
          <TextField
            type="search"
            icon="search"
            aria-label="Rechercher un ticket à lier"
            placeholder="Titre ou numéro du ticket à lier"
            value={query}
            onChange={search}
            disabled={disabled}
          />
          {term !== "" && <Results {...{ tickets, term, select, disabled }} />}
          {view.more && (
            <Button variant="ghost" size="sm" disabled={disabled} onClick={loadMore}>
              Charger plus de tickets
            </Button>
          )}
        </>
      )}
      <Existing {...fields} tickets={tickets} />
    </div>
  )
}

const Results = ({
  tickets,
  term,
  select,
  disabled,
}: {
  tickets: Candidates
  term: string
  select: (id: string) => void
  disabled: boolean
}) => {
  const number = "#" + term.replace(/^#/u, "")
  const results = [...tickets.values()].filter(
    (ticket) =>
      ticketNumber(ticket.id).toLowerCase() === number || fold(ticket.title).includes(term),
  )
  return results.length === 0 ? (
    <span role="status" style={secondary}>
      Aucun résultat parmi les tickets chargés.
    </span>
  ) : (
    <div style={{ maxHeight: 160, overflowY: "auto" }}>
      {results.map((ticket) => (
        <ListRow
          key={ticket.id}
          label={ticketLabel(ticket)}
          disabled={disabled}
          onClick={() => {
            select(ticket.id)
          }}
        />
      ))}
    </div>
  )
}
