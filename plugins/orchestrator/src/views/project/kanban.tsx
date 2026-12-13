import { cssVar, Icon, ListRow } from "@chatgpt-mod/ui"

import { meta } from "../../project/catalog.ts"
import type { TrackingView } from "../../tracking/board.ts"
import { agentName, preview, blockReason, type Item, stateLabel, ticketLabel } from "../model.ts"
import { line, secondary, StepIcon, truncate } from "../presentation.tsx"

const lanes = ["À faire", "En cours", "À valider", "Terminés"] as const
const laneOf = ({ progress }: Item) => {
  if (progress.state === "waiting") return 2
  if (progress.state === "done") return 3
  if (progress.state === "active" || progress.state === "paused") return 1
  return 0
}

const caption = (view: TrackingView, item: Item) => {
  const { ticket, progress } = item
  if (ticket.state === "closed" && progress.steps.length === 0) return "Fermé"
  const reason = blockReason(view, ticket.id)
  if (reason) return reason
  if (progress.state === "ready" && progress.steps.length === 0) return "Prêt"
  if (progress.state === "active") return progress.phase + " en cours"
  return stateLabel[progress.state]
}

type Props = { view: TrackingView; items: Item[]; select: (id: string) => void }
const attributes = (view: TrackingView, id: string) =>
  view.library ? meta(view.library.book, id)?.links : undefined
const childrenOf = (view: TrackingView, id: string) =>
  view.library?.book.entries.filter((row) => row.links.parent === id).length ?? 0
const CardLinks = ({ view, id }: { view: TrackingView; id: string }) => {
  const links = attributes(view, id)
  const kids = childrenOf(view, id)
  return (
    <>
      {" "}
      {kids > 0 && (
        <span>
          {kids} {kids === 1 ? "sous-ticket" : "sous-tickets"}
        </span>
      )}
      {links && links.parent !== null && <span style={truncate}>Sous-ticket</span>}
      {links && links.files.length > 0 && (
        <span>
          <Icon name="file" size={14} /> {links.files.length}
        </span>
      )}
    </>
  )
}
const cardStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  gap: 12,
  textAlign: "left",
  cursor: "pointer",
  width: "100%",
  padding: 14,
  background: cssVar("surface-elevated-secondary"),
  color: cssVar("text"),
  font: "inherit",
  border: "1px solid " + cssVar("border"),
  borderRadius: cssVar("radius-xl"),
  boxShadow: "0 1px 2px rgb(0 0 0 / 4%)",
} as const
const Card = ({ view, item, select }: Omit<Props, "items"> & { item: Item }) => {
  const { ticket, progress } = item
  const text = caption(view, item)
  const blocked = !!blockReason(view, ticket.id) || progress.state === "blocked"
  const name = ticketLabel(ticket)
  return (
    <button
      type="button"
      onClick={() => {
        select(ticket.id)
      }}
      style={cardStyle}
    >
      <strong
        style={{
          overflowWrap: "anywhere",
          fontWeight: cssVar("font-weight-semibold"),
          lineHeight: 1.4,
        }}
      >
        {name}
      </strong>
      <span
        style={{
          ...line,
          ...secondary,
          overflowWrap: "anywhere",
          gap: 6,
        }}
      >
        <span
          style={{
            ...line,
            flexWrap: "nowrap",
            gap: 5,
            marginInlineEnd: "auto",
            color:
              blocked || progress.state === "waiting"
                ? cssVar("caution-soft-text")
                : cssVar("text-secondary"),
          }}
        >
          <StepIcon state={blocked ? "blocked" : progress.state} />
          {text}
        </span>
        <CardLinks view={view} id={ticket.id} />
      </span>
    </button>
  )
}
const columns = {
  display: "grid",
  alignItems: "center",
  gridTemplateColumns: "minmax(190px,2fr) minmax(126px,1fr) minmax(100px,1fr) minmax(130px,1.3fr)",
  gap: 12,
  width: "100%",
}
const CompactRows = ({ items, view, select }: Props) => (
  <div>
    {items.map((item) => (
      <ListRow
        key={item.ticket.id}
        label={
          <span style={{ display: "grid", minWidth: 0, gap: 3 }}>
            <strong style={truncate}>{ticketLabel(item.ticket)}</strong>
            <span style={{ ...secondary, ...truncate }}>{caption(view, item)}</span>
          </span>
        }
        onClick={() => {
          select(item.ticket.id)
        }}
      />
    ))}
  </div>
)
export const TicketTable = ({
  view,
  items,
  select,
  compact = false,
}: Props & { compact?: boolean }) =>
  compact ? (
    <CompactRows {...{ items, view, select }} />
  ) : (
    <div style={{ minWidth: 630 }}>
      <div style={{ ...secondary, ...columns, padding: "7px 10px", boxSizing: "border-box" }}>
        <span>Ticket</span>
        <span>Étape</span>
        <span>Agent</span>
        <span>Dernière activité</span>
      </div>
      {items.map((item) => {
        const { ticket, progress } = item
        const status = caption(view, item)
        const detail = preview(progress.displayDetail ?? progress.detail)
        return (
          <ListRow
            key={ticket.id}
            selected={view.selected === ticket.id}
            onClick={() => {
              select(ticket.id)
            }}
            label={
              <span style={columns}>
                <strong style={truncate} title={ticket.title}>
                  {ticketLabel(ticket)}
                </strong>
                <span style={truncate} title={status}>
                  {status}
                </span>
                <span style={{ ...secondary, ...truncate }}>{agentName(progress) ?? "—"}</span>
                <span style={{ ...secondary, ...truncate }} title={detail}>
                  {detail && detail !== status ? detail : "—"}
                </span>
              </span>
            }
          />
        )
      })}
    </div>
  )
export const Kanban = ({ view, items, select }: Props) => (
  <div
    style={{
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit,minmax(min(210px,100%),1fr))",
      alignItems: "start",
      gap: 14,
      minHeight: 140,
    }}
  >
    {lanes.map((label, i) => {
      const rows = items.filter((item) => laneOf(item) === i)
      return (
        <section key={label} aria-label={label} style={{ display: "grid", gap: 10 }}>
          <div style={{ ...line, paddingBlock: 5 }}>
            <StepIcon
              state={i === 3 ? "done" : i === 2 ? "waiting" : i === 1 ? "active" : "ready"}
            />
            <b>{label}</b>
            <span style={secondary}>{rows.length}</span>
          </div>
          {rows.map((item) => (
            <Card key={item.ticket.id} item={item} view={view} select={select} />
          ))}
        </section>
      )
    })}
  </div>
)
