import { Button, cssVar, Dialog, IconButton, SegmentedControl, TextField } from "@chatgpt-mod/ui"

import type { PanelProps } from "../model.ts"
import { between, heading, line, secondary } from "../presentation.tsx"
import { destination, Editor, useTicketDialog } from "../tracking/editor.tsx"
import { Choose } from "../tracking/tickets.tsx"
export { PendingSave } from "./recovery.tsx"
import type { DashboardProps, useSelection } from "./dashboard.tsx"
const Creation = ({ board, view }: PanelProps) => {
  const [mode, show, close] = useTicketDialog<"new" | "batch">({ board, view })
  return (
    <>
      {board.projectOnly !== true && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            show("batch")
          }}
        >
          Préparer un lot
        </Button>
      )}
      <Button
        icon="plus"
        color="primary"
        variant="solid"
        disabled={view.busy}
        onClick={() => {
          show("new")
        }}
      >
        Nouveau ticket
      </Button>
      <Dialog
        width={mode === "new" ? 740 : 480}
        open={mode !== undefined}
        title={mode === "batch" ? "Préparer un lot" : "Nouveau ticket"}
        onOpenChange={close}
        description={destination(view)}
        dismissible={!view.busy}
      >
        {mode === "new" ? (
          <Editor board={board} view={view} close={close} />
        ) : (
          <Choose board={board} view={view} close={close} batch />
        )}
      </Dialog>
    </>
  )
}
export const Top = ({
  props,
  state,
  change,
}: { props: DashboardProps } & Pick<ReturnType<typeof useSelection>, "state" | "change">) => {
  const { view, board, onInspect, layout } = props
  const inTab = layout?.enabled === true
  return (
    <header style={between}>
      <div>
        {!inTab && onInspect && (
          <Button variant="ghost" size="xs" icon="arrow-left" onClick={onInspect}>
            Retour à la discussion
          </Button>
        )}
        <h2 style={{ ...heading, fontSize: cssVar("heading-sm") }}>
          {state.archive ? "Archives" : "Tickets"}
        </h2>
        <span style={secondary}>
          {board.projectOnly === true ? "" : view.project + " · "}
          {destination(view)}
        </span>
      </div>
      <div style={line}>
        {inTab && (
          <Button size="sm" icon={layout.full ? "collapse" : "expand"} onClick={layout.toggle}>
            {layout.full ? "Réduire" : "Plein écran"}
          </Button>
        )}
        <IconButton
          label="Actualiser"
          icon="refresh"
          disabled={view.busy}
          onClick={board.refresh}
        />
        <IconButton
          label={state.archive ? "Voir les tickets" : "Voir les archives"}
          icon={state.archive ? "arrow-left" : "archive"}
          onClick={() => {
            change({ archive: !state.archive, query: "", filter: "Tous", detail: [] })
          }}
        />
        {!state.archive && <Creation board={board} view={view} />}
      </div>
    </header>
  )
}
const filters = ["Tous", "À décider", "Bloqués", "En pause", "Arrêtés"]
export const Tools = ({
  state,
  change,
}: Pick<ReturnType<typeof useSelection>, "state" | "change">) => (
  <div style={{ ...between, marginBlock: 16 }}>
    <SegmentedControl
      label="Affichage des tickets"
      value={state.layout}
      onChange={(layout) => {
        change({ layout, top: 0, left: 0 })
      }}
      options={[
        { value: "board", label: "Tableau" },
        { value: "list", label: "Liste" },
      ]}
    />
    <div style={line}>
      {filters.map((label) => (
        <Button
          size="xs"
          variant="ghost"
          key={label}
          aria-pressed={state.filter === label}
          selected={state.filter === label}
          onClick={() => {
            change({ filter: label })
          }}
        >
          {label}
        </Button>
      ))}
    </div>
    <TextField
      type="search"
      icon="search"
      aria-label="Rechercher un ticket"
      placeholder="Rechercher"
      value={state.query}
      onChange={(query) => {
        change({ query })
      }}
    />
  </div>
)
