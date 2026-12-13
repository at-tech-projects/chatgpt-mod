import {
  defineStore,
  trackerSourceKey,
  type StorageClient,
  type TrackerTicket,
} from "@chatgpt-mod/sdk"
import { Button, IconButton, cssVar } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"
import { useEffect, useMemo, useState } from "react"

import { Links } from "../../project/catalog.ts"
import type { TrackingView } from "../../tracking/board.ts"
import { Markdown } from "../markdown.tsx"
import { ErrorMessage, line, secondary } from "../presentation.tsx"
import { Archive } from "../project/archive.tsx"
import type { FieldProps } from "./editor.tsx"

const Draft = Schema.Struct({
  title: Schema.String,
  body: Schema.String,
  closed: Schema.Boolean,
  links: Links,
  version: Schema.NullOr(Schema.String),
})
type Draft = typeof Draft.Type
interface Props {
  db: StorageClient
  view: TrackingView
  initial?: TrackerTicket | undefined
  value: Omit<Draft, "version">
  restore: (draft: Draft) => void
  disabled: boolean
}
const useDraftStore = ({ db, view, initial }: Props) => {
  const id = JSON.stringify([trackerSourceKey(view.source), initial?.id ?? null])
  const store = useMemo(() => defineStore("draft/" + id, 1, Schema.NullOr(Draft)), [id])
  const [saved, setSaved] = useState<Draft | null>(null)
  const [revision, setRevision] = useState<number>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    Effect.runFork(
      db.read(store).pipe(
        Effect.match({
          onSuccess: (result) => {
            if (active) {
              setSaved(result.value ?? null)
              setRevision(result.revision)
            }
          },
          onFailure: () => {
            if (active) setError("Brouillon indisponible.")
          },
        }),
      ),
    )
    return () => {
      active = false
    }
  }, [db, store])
  const write = (value: Draft | null) => {
    if (revision === undefined || busy) return
    setBusy(true)
    Effect.runFork(
      db.compareAndSet(store, revision, value).pipe(
        Effect.match({
          onSuccess: (rev) => {
            setError("")
            setSaved(value)
            setRevision(rev)
            setBusy(false)
          },
          onFailure: () => {
            setBusy(false)
            setError("Brouillon non enregistré. Vérifiez le quota ou rouvrez la fiche.")
          },
        }),
      ),
    )
  }
  return { saved, write, error, locked: busy || revision === undefined }
}

const Comparison = ({ draft, current }: { draft: string; current: string | undefined }) => (
  <details style={secondary}>
    <summary>La version du ticket a changé. Comparer les descriptions</summary>
    <p>Ticket actuel</p>
    <Markdown text={current ?? ""} />
    <p>Brouillon</p>
    <Markdown text={draft} />
  </details>
)

export const DraftControls = (props: Props) => {
  const { saved, write, error, locked } = useDraftStore(props)
  const { initial, disabled, value, restore } = props
  const version = initial?.version ?? null
  const changed = saved !== null && version !== saved.version
  const title = saved ? "Remplacer le brouillon" : "Garder un brouillon"
  return (
    <>
      <div style={line}>
        <Button
          variant="ghost"
          size="sm"
          disabled={locked || disabled}
          onClick={() => {
            write({ ...value, version })
          }}
        >
          {title}
        </Button>
        {saved && (
          <>
            <Button
              size="sm"
              disabled={disabled || locked}
              onClick={() => {
                restore(saved)
              }}
            >
              Reprendre le brouillon
            </Button>
            <IconButton
              label="Effacer le brouillon"
              icon="trash"
              disabled={disabled || locked}
              onClick={() => {
                write(null)
              }}
            />
            <span style={secondary}>Copie locale · {saved.title || "Sans titre"}</span>
          </>
        )}
      </div>
      {changed && <Comparison draft={saved.body} current={initial?.body} />}
      <ErrorMessage error={error} />
    </>
  )
}

export const Actions = ({ props, fields, save }: FieldProps & { save: () => void }) => {
  const { board, view, initial, close } = props
  const { saving, disabled, locked, label } = fields
  return (
    <div
      style={{
        ...line,
        position: "sticky",
        bottom: -16,
        background: cssVar("surface-elevated-secondary"),
        paddingBlock: 12,
        borderTop: "1px solid " + cssVar("border"),
      }}
    >
      {initial && (
        <Archive
          editing
          disabled={disabled}
          ticket={initial}
          board={board}
          view={view}
          onArchived={close}
        />
      )}
      <span style={{ flex: 1 }} />
      <Button onClick={close} variant="ghost" disabled={saving}>
        Annuler
      </Button>
      <Button color="primary" variant="solid" disabled={locked} onClick={save}>
        {label}
      </Button>
    </div>
  )
}
