import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Button, Checkbox, Dialog, IconButton, TextArea, TextField } from "@chatgpt-mod/ui"
import { useEffect, useRef, useState } from "react"

import { type PanelProps, sourceKey, ticketRef } from "../model.ts"
import { ErrorMessage, line, stack } from "../presentation.tsx"

interface DialogProps extends PanelProps {
  readonly close: () => void
}

interface EditProps extends DialogProps {
  readonly initial?: TrackerTicket
}

export const useTicketDialog = <T,>({ board, view }: PanelProps) => {
  const [dialog, setDialog] = useState<{ owner: typeof board; target: string; value: T }>()
  const target = JSON.stringify([view.projectId, sourceKey(view)])
  const changed = dialog !== undefined && (dialog.owner !== board || dialog.target !== target)
  useEffect(() => {
    if (changed) setDialog(undefined)
  }, [changed])
  const open = (value: T) => {
    if (board.view.get() === view) setDialog({ owner: board, target, value })
  }
  const close = () => {
    setDialog(undefined)
  }
  return [changed ? undefined : dialog?.value, open, close] as const
}

const editorTitle = (ticket?: TrackerTicket) =>
  ticket === undefined ? "Nouveau ticket" : "Modifier " + ticketRef(ticket)

const editorStatus = ({ view, initial }: EditProps, uncertain: string) => {
  const stale =
    initial !== undefined &&
    view.tickets.find((t) => t.id === initial.id)?.version !== initial.version
  const action = initial === undefined ? "Créer" : "Enregistrer"
  return {
    blocked: stale || uncertain !== "",
    error:
      uncertain ||
      (stale ? "La version a changé. Copiez votre brouillon et rouvrez le ticket." : view.error),
    label: view.source.kind === "github" ? action + " sur GitHub" : action,
  }
}

const useSaving = ({ board, view, close }: DialogProps) => {
  const [saving, setSaving] = useState(false)
  const warning = view.error.startsWith("Écriture non confirmée") ? view.error : ""
  const [uncertain, setUncertain] = useState(warning)
  const submitted = useRef(false)
  useEffect(() => {
    if (warning !== "") setUncertain(warning)
    if (!saving || view.busy) return
    if (view.error === "") close()
    else {
      submitted.current = false
      setSaving(false)
    }
  }, [saving, view.busy, view.error, warning, close])
  const begin = () => {
    if (submitted.current || board.view.get() !== view) return false
    submitted.current = true
    setSaving(true)
    return true
  }
  return { saving, begin, uncertain: uncertain || warning }
}

export const Editor = (props: EditProps) => {
  const { board, view, initial, close } = props
  const [title, setTitle] = useState(initial?.title ?? "")
  const [body, setBody] = useState(initial?.body ?? "")
  const [closed, setClosed] = useState(initial?.state === "closed")
  const { saving, begin, uncertain } = useSaving(props)
  if (initial?.version === "") return null
  const disabled = view.busy || saving
  const { blocked, error, label } = editorStatus(props, uncertain)
  const locked = disabled || blocked || title.trim() === ""
  const save = () => {
    if (locked || !begin()) return
    if (initial === undefined) board.create(title.trim(), body)
    else board.update({ ...initial, title: title.trim(), body, state: closed ? "closed" : "open" })
  }
  return (
    <div style={stack}>
      <TextField
        label="Titre"
        value={title}
        onChange={setTitle}
        disabled={disabled}
        maxLength={256}
      />
      <TextArea
        label="Description"
        value={body}
        onChange={setBody}
        disabled={disabled}
        rows={6}
        maxLength={65536}
      />
      {initial !== undefined && (
        <Checkbox checked={closed} onCheckedChange={setClosed} disabled={disabled}>
          Ticket fermé
        </Checkbox>
      )}
      <ErrorMessage error={error} />
      <div style={{ ...line, justifyContent: "flex-end" }}>
        <Button onClick={close} variant="ghost" disabled={saving}>
          Annuler
        </Button>
        <Button color="primary" variant="solid" disabled={locked} onClick={save}>
          {label}
        </Button>
      </div>
    </div>
  )
}

export const destination = ({ source }: PanelProps["view"]) => {
  if (source.kind === "github") return "GitHub Issues · " + source.repo
  return source.kind === "sqlite" ? "SQLite local" : "Markdown local"
}

type TicketProps = PanelProps & { readonly ticket: TrackerTicket }

export const Edit = (props: TicketProps) =>
  props.ticket.version === "" ? null : <EditDialog key={props.ticket.id} {...props} />

const EditDialog = ({ board, view, ticket }: TicketProps) => {
  const [initial, open, close] = useTicketDialog<TrackerTicket>({ board, view })
  return (
    <>
      <IconButton
        icon="pencil"
        size="md"
        label="Modifier le ticket"
        onClick={() => {
          open(ticket)
        }}
      />
      <Dialog
        open={initial !== undefined}
        title={<span style={{ overflowWrap: "anywhere" }}>{editorTitle(initial)}</span>}
        description={destination(view)}
        onOpenChange={close}
        dismissible={!view.busy}
      >
        {initial !== undefined && (
          <Editor board={board} view={view} initial={initial} close={close} />
        )}
      </Dialog>
    </>
  )
}
