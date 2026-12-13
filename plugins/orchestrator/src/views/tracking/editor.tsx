import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Checkbox, Dialog, IconButton, TextField } from "@chatgpt-mod/ui"
import { useEffect, useRef, useState } from "react"

import { blank, meta, cycle } from "../../project/catalog.ts"
import { type PanelProps, ticketRef } from "../model.ts"
import { ErrorMessage, stack } from "../presentation.tsx"
import { Relations } from "../project/relations.tsx"
import { MarkdownComposer } from "./composer.tsx"
import { useTicketDialog, useLinkVersion } from "./ticket-dialog.ts"
export { useTicketDialog } from "./ticket-dialog.ts"
import { Actions, DraftControls } from "./draft.tsx"

interface DialogProps extends PanelProps {
  readonly close: () => void
}

interface EditProps extends DialogProps {
  readonly proposal?: string
  readonly initial?: TrackerTicket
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

const useDraft = (props: EditProps) => {
  const { initial } = props
  const proposal = props.proposal ?? ""
  const headline = proposal
    .split("\n", 1)[0]
    ?.replace(/^#+\s*/u, "")
    .slice(0, 120)
  const [title, setTitle] = useState(initial?.title ?? headline ?? "")
  const [body, setBody] = useState([initial?.body, proposal].filter(Boolean).join("\n\n"))
  const [closed, setClosed] = useState(initial?.state === "closed")
  return { title, setTitle, body, setBody, closed, setClosed }
}

const useEditor = (props: EditProps) => {
  const { view, initial } = props
  const { title, setTitle, body, setBody, closed, setClosed } = useDraft(props)
  const { saving, begin, uncertain } = useSaving(props)
  const [pending, setPending] = useState(false)
  const [links, setLinks] = useState(() =>
    initial && view.library ? (meta(view.library.book, initial.id)?.links ?? blank) : blank,
  )
  const staleLinks = useLinkVersion(props)
  const problem = staleLinks
    ? "Les liens ont changé. Gardez un brouillon et rouvrez le ticket."
    : view.library
      ? cycle(view.library.book, initial?.id ?? "", links)
      : ""
  const disabled = view.busy || saving || pending
  const { blocked, error, label } = editorStatus(props, uncertain)
  const locked = disabled || !!problem || blocked || title.trim() === "" || body.length > 65536
  return {
    title,
    setTitle,
    body,
    setBody,
    closed,
    setClosed,
    saving,
    begin,
    problem,
    disabled,
    locked,
    error,
    label,
    links,
    setLinks,
    setPending,
  }
}

const persist = ({ board, initial, view }: EditProps, fields: ReturnType<typeof useEditor>) => {
  const { locked, begin, title, body, closed, links } = fields

  if (locked || !begin()) return
  const extra: [] | [typeof links] = view.library ? [links] : []
  if (initial === undefined) board.create(title.trim(), body, ...extra)
  else
    board.update(
      { ...initial, title: title.trim(), body, state: closed ? "closed" : "open" },
      ...extra,
    )
}

export type FieldProps = { props: EditProps; fields: ReturnType<typeof useEditor> }
const TicketFields = ({ props, fields }: FieldProps) => {
  const { initial, view } = props
  const {
    title,
    setTitle,
    disabled,
    body,
    setBody,
    links,
    setLinks,
    setPending,
    closed,
    setClosed,
  } = fields
  return (
    <>
      <TextField
        label="Titre"
        value={title}
        onChange={setTitle}
        disabled={disabled}
        maxLength={256}
      />
      <MarkdownComposer
        text={body}
        change={setBody}
        disabled={disabled}
        links={links}
        attach={setLinks}
        pending={setPending}
      />
      <Relations
        loadMore={props.board.loadMore}
        links={links}
        change={setLinks}
        view={view}
        id={initial?.id ?? ""}
        disabled={disabled}
      />
      {initial !== undefined && (
        <Checkbox checked={closed} onCheckedChange={setClosed} disabled={disabled}>
          Ticket fermé
        </Checkbox>
      )}
    </>
  )
}
export const Editor = (props: EditProps) => {
  const { initial } = props
  const fields = useEditor(props)
  const { error, problem } = fields
  const save = () => {
    persist(props, fields)
  }
  if (initial?.version === "") return null
  return (
    <div style={stack}>
      <TicketFields props={props} fields={fields} />
      {props.board.storage && (
        <DraftControls
          db={props.board.storage}
          view={props.view}
          initial={initial}
          value={{
            title: fields.title,
            body: fields.body,
            closed: fields.closed,
            links: fields.links,
          }}
          disabled={fields.disabled}
          restore={(draft) => {
            fields.setBody(draft.body)
            fields.setTitle(draft.title)
            fields.setLinks(draft.links)
            fields.setClosed(draft.closed)
          }}
        />
      )}
      <ErrorMessage
        error={
          fields.body.length > 65536
            ? "Description trop longue. Limite de 65 536 caractères."
            : problem || error
        }
      />
      <Actions props={props} fields={fields} save={save} />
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
        width={740}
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
