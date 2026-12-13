import { Button, Sheet } from "@chatgpt-mod/ui"
import { useState, useLayoutEffect, useRef } from "react"

import { meta } from "../../project/catalog.ts"
import type { Board } from "../../tracking/board.ts"
import { type Item, type PanelProps, itemsFor, matches, sourceKey, blockReason } from "../model.ts"
import { LoadMore, pane, secondary, Status, ErrorMessage } from "../presentation.tsx"
import { TicketDetails } from "../tracking/ticket-details.tsx"
import { Kanban, TicketTable } from "./kanban.tsx"
import { Top, Tools, PendingSave } from "./toolbar.tsx"

export interface DashboardProps extends PanelProps {
  layout?: { full: boolean; enabled: boolean; toggle: () => void } | undefined
  onSession?: ((id: string) => void) | undefined
  onInspect?: (() => void) | undefined
}
type Selection = {
  query: string
  layout: string
  archive: boolean
  scope: string
  top: number
  left: number
  filter: string
  detail: string[]
}
const memory = new WeakMap<Board["view"], Selection>()
export const useSelection = ({ board, view }: PanelProps) => {
  const previous = memory.get(board.view)
  const scope = sourceKey(view)
  const [state, set] = useState<Selection>(() =>
    previous?.scope === scope
      ? previous
      : {
          scope,
          query: "",
          layout: "",
          archive: false,
          top: 0,
          left: 0,
          filter: "Tous",
          detail: [],
        },
  )
  const change = (patch: Partial<Selection>) => {
    const next = { ...state, ...patch }
    memory.set(board.view, next)
    set(next)
  }
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (ref.current) {
      ref.current.scrollTop = state.top
      ref.current.scrollLeft = state.left
    }
  }, [scope, state.layout])
  return { ref, state, change }
}

const matchFilter = (item: Item, view: PanelProps["view"], filter: string) => {
  const state = item.progress.state
  if (filter === "Bloqués") return state === "blocked" || !!blockReason(view, item.ticket.id)
  if (filter === "À décider") return state === "waiting"
  if (filter === "En pause") return state === "paused"
  if (filter === "Arrêtés") return state === "cancelled"
  return true
}
const Back = ({ trail, visit }: { trail: string[]; visit: (path: string[]) => void }) => (
  <>
    {" "}
    {trail.length > 1 && (
      <Button
        size="sm"
        icon="arrow-left"
        variant="ghost"
        onClick={() => {
          visit(trail.slice(0, -1))
        }}
      >
        Retour au ticket
      </Button>
    )}
  </>
)
type DrawerProps = { props: DashboardProps; trail: string[]; visit: (path: string[]) => void }
const Drawer = ({ props, trail, visit }: DrawerProps) => {
  const { board, view, onSession } = props
  const id = trail.at(-1)
  const item = [...itemsFor(view), ...itemsFor(view, true)].find((i) => i.ticket.id === id)
  const hidden =
    id !== undefined && view.library ? meta(view.library.book, id)?.hidden === true : false
  const close = () => {
    visit([])
  }
  return (
    <Sheet
      open={item !== undefined}
      width={480}
      onOpenChange={close}
      title={hidden ? "Ticket archivé" : "Fiche du ticket"}
    >
      <Back trail={trail} visit={visit} />
      <ErrorMessage error={view.error} />
      {item && (
        <TicketDetails
          key={item.ticket.id}
          {...item}
          board={board}
          view={view}
          visit={(target) => {
            visit([...trail, target])
          }}
        />
      )}
      {item && onSession && !hidden && (
        <Button
          size="sm"
          icon="chat"
          onClick={() => {
            close()
            onSession(item.ticket.id)
          }}
        >
          Ouvrir une session de pilotage
        </Button>
      )}
    </Sheet>
  )
}

const dashboardStyle = {
  ...pane,
  padding: "18px clamp(12px,2.4%,26px)",
  display: "flex",
  flexDirection: "column",
} as const
const Empty = ({ busy }: { busy: boolean }) => (
  <div role="status" style={secondary}>
    {busy ? "Chargement…" : "Aucun ticket à afficher."}
  </div>
)
const OverviewStatus = ({ board, view }: PanelProps) => (
  <>
    {board.projectOnly === true ? (
      <ErrorMessage error={view.error} />
    ) : (
      <Status board={board} view={view} />
    )}
  </>
)
export const Dashboard = (props: DashboardProps) => {
  const { board, view } = props
  const { ref, state: saved, change } = useSelection(props)
  const compact = props.layout?.full === false
  const state = { ...saved, layout: saved.layout || (compact ? "list" : "board") }
  const items = itemsFor(view, state.archive)
  const results = items.filter((t) => matches(t, state.query) && matchFilter(t, view, state.filter))
  function visit(detail: string[]) {
    change({ detail })
  }
  function open(id: string) {
    change({ detail: [id] })
  }
  return (
    <section aria-label="Tickets du projet" style={dashboardStyle}>
      <PendingSave board={board} view={view} />
      <Top props={props} state={state} change={change} />
      <OverviewStatus board={board} view={view} />
      <Tools state={state} change={change} />
      <div style={{ ...secondary, marginBottom: 10 }}>
        {results.length} sur {items.length} {view.more ? "chargés · liste partielle" : ""}
      </div>
      <div
        ref={ref}
        style={{
          overflow: "auto",
          minHeight: 152,
          flex: 1,
          marginBottom: compact ? 0 : "min(13vh,108px)",
        }}
        onScroll={(e) => {
          saved.top = e.currentTarget.scrollTop
          saved.left = e.currentTarget.scrollLeft
          memory.set(board.view, saved)
        }}
      >
        {state.layout === "board" ? (
          <Kanban items={results} view={view} select={open} />
        ) : (
          <TicketTable compact={compact} items={results} view={view} select={open} />
        )}
        {results.length === 0 && <Empty busy={view.busy} />}
        <LoadMore board={board} view={view} />
      </div>
      <Drawer props={props} trail={state.detail} visit={visit} />
    </section>
  )
}
