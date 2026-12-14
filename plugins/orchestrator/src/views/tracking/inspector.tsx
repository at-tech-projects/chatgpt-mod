import { useReadable } from "@chatgpt-mod/sdk"
import { Badge, IconButton, ListRow, Tabs } from "@chatgpt-mod/ui"

import { blockReason, type BoardProps, itemsFor, type PanelProps, sourceKey } from "../model.ts"
import {
  between,
  heading,
  line,
  LoadMore,
  pane,
  secondary,
  stack,
  Status,
} from "../presentation.tsx"
import { Activity } from "./activity.tsx"
import { contributionBadge } from "./contributions.tsx"
import { Interventions } from "./interventions.tsx"
import { LaunchReady } from "./launch-ready.tsx"
import { TicketDetails } from "./ticket-details.tsx"
import { Add, TicketRow } from "./tickets.tsx"

const emptyBoard = (view: PanelProps["view"]) =>
  view.protectedSession?.status === "guarded"
    ? "Décrivez votre idée dans le chat. Le découpage proposé par la racine apparaît ici, prêt à examiner. Vous pouvez aussi choisir « Affiner un besoin »."
    : "Ajoutez un ticket pour commencer le suivi."
const Tickets = ({ board, view }: PanelProps) => {
  const items = itemsFor(view)
  const current = items.find((item) => item.ticket.id === view.selected) ?? items[0]
  return (
    <div style={stack}>
      {items.length === 0 && (
        <div role="status" style={secondary}>
          {view.busy ? "Chargement des tickets…" : emptyBoard(view)}
        </div>
      )}
      <LaunchReady board={board} view={view} />
      {(items.length > 1 || view.more) && (
        <div style={{ maxHeight: "min(38vh, 240px)", overflow: "auto" }}>
          {items.map((item) => (
            <ListRow
              key={item.ticket.id}
              selected={item === current}
              label={<TicketRow {...item} reason={blockReason(view, item.ticket.id)} />}
              meta={contributionBadge(item.progress)}
              onClick={() => {
                board.select(item.ticket.id)
              }}
            />
          ))}
          <LoadMore board={board} view={view} />
        </div>
      )}
      {current !== undefined && (
        <TicketDetails key={current.ticket.id} board={board} view={view} {...current} />
      )}
    </div>
  )
}

type InspectorProps = BoardProps & { readonly onOverview?: () => void }

const InspectorTitle = ({ view }: Pick<PanelProps, "view">) => (
  <div style={{ ...line, gap: 6 }}>
    <h2 style={heading}>Suivi</h2>
    {view.protectedSession?.status === "guarded" && (
      <span
        role="status"
        title="La discussion coordonne le travail. Le développement se fait dans une copie dédiée."
      >
        <Badge size="sm" icon="lock" pill>
          Contrôle local actif
        </Badge>
      </span>
    )}
  </div>
)
export const Inspector = ({ board, onOverview }: InspectorProps) => {
  const view = useReadable(board.view)
  return (
    <section
      key={sourceKey(view)}
      style={{ ...pane, padding: "8px 10px 0", scrollPaddingBottom: 80 }}
      aria-label="Inspecteur"
    >
      <header style={{ ...between, marginBottom: 4, paddingInlineStart: 4 }}>
        <InspectorTitle view={view} />
        <div style={{ ...line, gap: 2 }}>
          <Add board={board} view={view} compact />
          <IconButton
            icon="refresh"
            label="Actualiser"
            disabled={view.busy}
            onClick={board.refresh}
          />
          {onOverview !== undefined && (
            <IconButton icon="board" label="Voir tous les tickets" onClick={onOverview} />
          )}
        </div>
      </header>
      <Status board={board} view={view} />
      <Interventions board={board} view={view} />
      <Tabs
        label="Inspecteur"
        items={[
          {
            value: "tickets",
            label: (
              <>
                Tickets{" "}
                <Badge size="sm" pill>
                  {itemsFor(view).length}
                </Badge>
              </>
            ),
            content: <Tickets board={board} view={view} />,
          },
          { value: "activity", label: "Activité", content: <Activity board={board} view={view} /> },
        ]}
      />
    </section>
  )
}
