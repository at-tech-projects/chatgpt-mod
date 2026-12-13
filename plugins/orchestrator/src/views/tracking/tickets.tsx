import type { TrackerTicket } from "@chatgpt-mod/sdk"
import {
  Button,
  Checkbox,
  Dialog,
  IconButton,
  ListRow,
  Menu,
  MenuItem,
  SearchField,
} from "@chatgpt-mod/ui"
import { useState } from "react"

import {
  blockReason,
  canStart,
  countLabel,
  executionBlock,
  type Item,
  itemsFor,
  matches,
  type PanelProps,
  stateLabel,
  ticketLabel,
} from "../model.ts"
import {
  ErrorMessage,
  line,
  LoadMore,
  secondary,
  stack,
  StepIcon,
  truncate,
} from "../presentation.tsx"
import { Editor, destination, useTicketDialog } from "./editor.tsx"

export const TicketRow = ({ ticket, progress, reason }: Item & { reason?: string }) => {
  const { state, phase } = progress
  const status =
    reason !== undefined && reason !== ""
      ? reason
      : ticket.state === "closed" && progress.steps.length === 0
        ? "Fermé"
        : state === "active" && phase !== ""
          ? phase + " en cours"
          : stateLabel[state]
  return (
    <span
      style={{ ...stack, gridTemplateColumns: "18px minmax(0,1fr)", gap: 8, alignItems: "center" }}
    >
      <span style={{ display: "grid", placeItems: "center" }}>
        <StepIcon state={reason !== undefined && reason !== "" ? "blocked" : state} />
      </span>
      <span style={{ ...stack, gap: 1 }}>
        <span style={truncate}>{ticketLabel(ticket)}</span>
        <span style={{ ...truncate, ...secondary }}>{status}</span>
      </span>
    </span>
  )
}

interface DialogProps extends PanelProps {
  readonly close: () => void
}

interface ChooseProps extends DialogProps {
  readonly batch: boolean
  readonly onInspect?: (() => void) | undefined
}

export const Choose = (props: ChooseProps) => {
  const { board, view, batch, onInspect, close } = props
  const [query, search] = useState("")
  const [chosen, setChosen] = useState<readonly TrackerTicket[]>([])
  const items = itemsFor(view).filter((item) => !batch || canStart(item))
  const visible = items.filter((item) => matches(item, query))
  const clear = () => {
    setChosen([])
  }
  return (
    <div style={{ ...stack, overflowWrap: "anywhere" }}>
      <SearchField value={query} onChange={search} placeholder="Rechercher un ticket" />
      {visible.length === 0 && <span style={secondary}>Aucun ticket disponible.</span>}
      <div style={{ ...stack, gap: batch ? 12 : 2 }}>
        {visible.map(({ ticket, progress }) => {
          if (!batch)
            return (
              <ListRow
                key={ticket.id}
                label={<TicketRow ticket={ticket} progress={progress} />}
                selected={ticket.id === view.selected}
                onClick={() => {
                  board.select(ticket.id)
                  close()
                  onInspect?.()
                }}
              />
            )
          const checked = chosen.some((t) => t.id === ticket.id)
          const toggle = () => {
            setChosen(checked ? chosen.filter((t) => t.id !== ticket.id) : [...chosen, ticket])
          }
          return (
            <Checkbox
              key={ticket.id}
              checked={checked}
              disabled={!!blockReason(view, ticket.id)}
              onCheckedChange={toggle}
            >
              {ticketLabel(ticket)} {blockReason(view, ticket.id)}
            </Checkbox>
          )
        })}
      </div>
      <LoadMore board={board} view={view} />
      <ErrorMessage error={view.error} />
      {batch && <Launch {...props} chosen={chosen} items={items} clear={clear} />}
    </div>
  )
}

interface LaunchProps extends DialogProps {
  readonly chosen: readonly TrackerTicket[]
  readonly items: ReturnType<typeof itemsFor>
  readonly clear: () => void
}

const Launch = ({ board, view, chosen, items, clear, close }: LaunchProps) => {
  const stale = chosen.some(
    (t) =>
      !!blockReason(view, t.id) ||
      !items.some(({ ticket }) => ticket.id === t.id && ticket.version === t.version),
  )
  const blocked = items.filter((item) => blockReason(view, item.ticket.id) !== "").length
  const reason =
    view.protectedSession?.coordinationAvailable === false
      ? "Actualisez la liste des modèles."
      : executionBlock(view)
  const launch = () => {
    if (board.view.get() !== view) return
    board.startBatch(chosen.map((t) => t.id))
    close()
  }
  return (
    <div style={stack}>
      <div style={secondary}>
        {countLabel(view.concurrency, "tâche simultanée", "tâches simultanées")} au maximum
      </div>
      {blocked > 0 && (
        <div role="status">
          {items.length - blocked} prêts · {blocked} bloqués
        </div>
      )}
      {reason !== "" && <span>{reason}</span>}
      {stale && (
        <ErrorMessage error="La sélection a changé. Effacez-la puis vérifiez les tickets." />
      )}
      <div style={{ ...line, justifyContent: "flex-end" }}>
        <Button variant="ghost" disabled={chosen.length === 0} onClick={clear}>
          Effacer
        </Button>
        <Button
          color="primary"
          variant="solid"
          disabled={reason !== "" || stale || view.busy || chosen.length === 0}
          onClick={launch}
        >
          {chosen.length === 0
            ? "Sélectionner des tickets"
            : "Lancer " + countLabel(chosen.length, "ticket", "tickets")}
        </Button>
      </div>
    </div>
  )
}

const modes = {
  new: "Nouveau ticket",
  choose: "Choisir un ticket existant",
  batch: "Préparer un lot",
}

interface AddProps extends PanelProps {
  readonly compact?: boolean
  readonly onInspect?: (() => void) | undefined
}

export const Add = ({ board, view, onInspect, compact = false }: AddProps) => {
  const [mode, setMode, close] = useTicketDialog<keyof typeof modes>({ board, view })
  const trigger = compact ? (
    <IconButton icon="plus" label="Ajouter" tooltip={false} />
  ) : (
    <Button color="primary" variant="solid" size="lg" icon="plus">
      Ajouter
    </Button>
  )
  return (
    <>
      <Menu label="Ajouter" placement="bottom-end" trigger={trigger}>
        {(["new", "choose", "batch"] as const).map((key) => (
          <MenuItem
            key={key}
            onSelect={() => {
              setMode(key)
            }}
          >
            {modes[key]}
          </MenuItem>
        ))}
      </Menu>
      <Dialog
        width={mode === "new" ? 740 : 480}
        open={mode !== undefined}
        title={mode === undefined ? "" : modes[mode]}
        onOpenChange={close}
        description={destination(view)}
        dismissible={!view.busy}
      >
        {mode === "new" ? (
          <Editor board={board} view={view} close={close} />
        ) : (
          <Choose
            board={board}
            view={view}
            batch={mode === "batch"}
            onInspect={onInspect}
            close={close}
          />
        )}
      </Dialog>
    </>
  )
}
