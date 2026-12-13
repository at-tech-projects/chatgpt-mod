import { useReadable } from "@chatgpt-mod/sdk"
import { Button, cssVar, IconButton, TextField } from "@chatgpt-mod/ui"
import { useState } from "react"

import type { TicketState } from "../../tracking/board.ts"
import {
  type BoardProps,
  countLabel,
  type Item,
  itemsFor,
  matches,
  type PanelProps,
  sourceKey,
} from "../model.ts"
import {
  between,
  heading,
  line,
  LoadMore,
  muted,
  pane,
  secondary,
  Status,
} from "../presentation.tsx"
import { Dashboard, type DashboardProps } from "../project/dashboard.tsx"
import { ColumnNames, Row } from "./rows.tsx"
import { Add } from "./tickets.tsx"

const filters = ["Tous", "À décider", "En cours", "En attente", "Terminés"] as const
type Filter = (typeof filters)[number]
const groups: Record<TicketState, Filter> = {
  waiting: "À décider",
  active: "En cours",
  ready: "En attente",
  blocked: "En attente",
  paused: "En attente",
  done: "Terminés",
  cancelled: "Terminés",
}

const count = (items: readonly Item[], filter: Filter) =>
  items.filter((item) => filter === "Tous" || groups[item.progress.state] === filter).length

const headline = (items: readonly Item[]) => {
  const waiting = count(items, "À décider")
  const active = count(items, "En cours")
  const labels = []
  if (waiting > 0) labels.push(countLabel(waiting, "décision attendue", "décisions attendues"))
  if (active > 0) labels.push(countLabel(active, "ticket en cours", "tickets en cours"))
  return labels.join(", ") || countLabel(items.length, "ticket", "tickets")
}

interface FiltersProps {
  readonly items: readonly Item[]
  readonly filter: Filter
  readonly change: (filter: Filter) => void
}

const Filters = ({ items, filter, change }: FiltersProps) => (
  <div role="group" aria-label="Filtrer les tickets" style={{ ...line, gap: 4 }}>
    {filters.map((label) => (
      <Button
        key={label}
        size="sm"
        variant="ghost"
        selected={filter === label}
        aria-pressed={filter === label}
        onClick={() => {
          change(label)
        }}
      >
        {label} <span style={{ color: muted }}>{count(items, label)}</span>
      </Button>
    ))}
  </div>
)

interface Navigation {
  layout?: DashboardProps["layout"]
  readonly dashboard?: boolean
  readonly onSession?: ((id: string) => void) | undefined
  readonly onInspect?: (() => void) | undefined
}

interface ToolsProps extends FiltersProps, PanelProps {
  readonly query: string | undefined
  readonly search: (value: string | undefined) => void
}

const Tools = (props: ToolsProps) => {
  const { board, view, query, search } = props
  const toggleSearch = () => {
    search(query === undefined ? "" : undefined)
  }
  return (
    <>
      <div style={{ ...between, marginBlock: "10px 6px" }}>
        <Filters {...props} />
        <div style={{ ...line, gap: 2 }}>
          <IconButton
            icon="refresh"
            label="Actualiser"
            disabled={view.busy}
            onClick={board.refresh}
          />
          <IconButton
            icon="search"
            label="Rechercher"
            aria-expanded={query !== undefined}
            onClick={toggleSearch}
          />
        </div>
      </div>
      {query !== undefined && (
        <div style={{ marginBottom: 8 }}>
          <TextField
            type="search"
            aria-label="Rechercher un ticket"
            icon="search"
            autoFocus
            value={query}
            onChange={search}
            placeholder="Titre, numéro, agent ou étape"
          />
        </div>
      )}
    </>
  )
}

const Tracking = ({ board, view, onInspect }: PanelProps & Navigation) => {
  const [filter, change] = useState<Filter>("Tous")
  const [query, search] = useState<string>()
  const items = itemsFor(view)
  const results = items.filter((item) => matches(item, query ?? ""))
  const visible = results.filter(
    (item) => filter === "Tous" || groups[item.progress.state] === filter,
  )
  return (
    <section aria-label="Suivi" style={{ ...pane, padding: "16px clamp(12px, 2.5%, 28px)" }}>
      <header style={between}>
        <h2
          style={{
            ...heading,
            fontSize: cssVar("heading-sm"),
            fontWeight: cssVar("font-weight-medium"),
          }}
        >
          {headline(items)}
        </h2>
        <Add board={board} view={view} onInspect={onInspect} />
      </header>
      <Status board={board} view={view} />
      <Tools
        board={board}
        view={view}
        items={results}
        filter={filter}
        change={change}
        query={query}
        search={search}
      />
      <ColumnNames />
      {visible.map((item) => (
        <Row key={item.ticket.id} board={board} view={view} {...item} onInspect={onInspect} />
      ))}
      {visible.length === 0 && (
        <p role="status" style={secondary}>
          {view.busy ? "Chargement des tickets…" : "Aucun ticket à afficher."}
        </p>
      )}
      <LoadMore board={board} view={view} />
    </section>
  )
}

export const Overview = ({
  board,
  onInspect,
  dashboard,
  onSession,
  layout,
}: BoardProps & Navigation) => {
  const view = useReadable(board.view)
  if (dashboard === true)
    return (
      <Dashboard
        key={sourceKey(view)}
        board={board}
        view={view}
        onSession={onSession}
        layout={layout}
        onInspect={onInspect}
      />
    )
  return <Tracking key={sourceKey(view)} board={board} view={view} onInspect={onInspect} />
}
