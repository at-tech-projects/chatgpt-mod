import {
  Check,
  History,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  decisions,
  labels,
  priorities,
  type Review,
  type Note,
  type Shot,
  type Entry,
} from "../model.ts"
import { HistoryList } from "./history.tsx"
import { Metadata } from "./metadata.tsx"

interface Props {
  revision: number
  reset: React.ReactNode
  archived: boolean
  shot: Shot
  review: Review
  selected: string
  focus: (id: string) => void
  save: (review: Review, mode?: "restore") => void
  add: () => void
  previous: Entry | undefined
}
const icons = {
  approved: Check,
  change: Pencil,
  remove: Trash2,
  discuss: MessageSquare,
  pending: RotateCcw,
}
const Decisions = ({ review, save }: Props) => (
  <div className="decisions">
    {decisions
      .filter((d) => d !== "pending")
      .map((d) => {
        const Icon = icons[d]
        const active = review.decision === d
        return (
          <button
            key={d}
            className={d}
            aria-pressed={active}
            onClick={() => {
              save({ ...review, decision: active ? "pending" : d })
            }}
          >
            <Icon />
            {labels[d]}
          </button>
        )
      })}
  </div>
)

const Annotation = ({
  note,
  index,
  selected,
  focus,
  update,
  remove,
}: {
  note: Note
  index: number
  selected: boolean
  focus: () => void
  update: (p: Partial<Note>) => void
  remove: () => void
}) => {
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (selected) {
      field.current?.focus()
      field.current?.scrollIntoView({ block: "nearest" })
    }
  }, [selected])
  return (
    <article className={selected ? "active" : ""}>
      <div className="row">
        <button onClick={focus}>
          <b>{index + 1}</b>
          {note.zone ? "Zone" : "Vue entière"}
        </button>
        <button title="Supprimer le retour" onClick={remove}>
          <Trash2 />
        </button>
      </div>
      <textarea
        ref={field}
        onFocus={focus}
        placeholder="Décris la correction attendue…"
        aria-label={"Commentaire " + String(index + 1)}
        value={note.body}
        onChange={(e) => {
          update({ body: e.target.value })
        }}
        rows={3}
      />
      <Options note={note} update={update} />
    </article>
  )
}

const Comments = ({ review, selected, focus, save, add }: Props) => {
  const { notes } = review
  if (notes.length === 0)
    return (
      <div className="empty">
        <MessageSquarePlus size={28} />
        <strong>Ton premier retour</strong>
        <p>Indique la zone sur la capture ou commente toute la vue.</p>
        <button onClick={add}>+ Commenter la vue</button>
      </div>
    )
  return (
    <div className="comments">
      {notes.map((n, i) => (
        <Annotation
          key={n.id}
          note={n}
          index={i}
          selected={selected === n.id}
          focus={() => {
            focus(n.id)
          }}
          remove={() => {
            save({ ...review, notes: notes.filter((item) => item !== n) })
          }}
          update={(patch) => {
            save({ ...review, notes: notes.with(i, { ...n, ...patch }) })
          }}
        />
      ))}
      <button onClick={add}>+ Commenter la vue</button>
    </div>
  )
}

export const Notes = (props: Props) => {
  const [history, show] = useState(false)
  const { review, shot, previous, save } = props
  const close = show.bind(null, false)
  useEffect(() => {
    if (props.selected) show(false)
  }, [props.selected])
  return (
    <aside className="right">
      <div className="decision">
        <div className="row">
          <strong>Décision</strong>
          <button title="Historique" onClick={show.bind(null, !history)}>
            <History />
            Historique
          </button>
        </div>
        <fieldset disabled={props.archived}>
          <Decisions {...props} />
        </fieldset>
        {props.reset}
      </div>
      <Metadata shot={shot} />
      {previous && previous.hash !== shot.hash && (
        <button className="alert" onClick={show.bind(null, true)}>
          Rendu modifié · Voir les anciens retours
        </button>
      )}
      <NotesTitle history={history} review={review} close={close} />
      {history ? (
        <HistoryList
          key={shot.id + ":" + props.revision}
          archived={props.archived}
          shot={shot}
          restore={(value) => {
            save(value, "restore")
            close()
          }}
        />
      ) : (
        <fieldset className="note-fields" disabled={props.archived}>
          <Comments {...props} />
        </fieldset>
      )}
    </aside>
  )
}

const Options = ({ note, update }: { note: Note; update: (p: Partial<Note>) => void }) => (
  <div className="row">
    <select
      aria-label="Priorité"
      value={note.priority}
      onChange={(e) => {
        update({ priority: priorities.find((p) => p === e.target.value) ?? "Normale" })
      }}
    >
      {priorities.map((p) => (
        <option key={p}>{p}</option>
      ))}
    </select>
    <label>
      <input
        type="checkbox"
        checked={note.both}
        onChange={() => {
          update({ both: !note.both })
        }}
      />
      Deux thèmes
    </label>
  </div>
)

const NotesTitle = ({
  history,
  review,
  close,
}: {
  history: boolean
  review: Review
  close: () => void
}) => (
  <div className="row heading">
    <strong>{history ? "Historique" : "Commentaires"}</strong>
    {history ? (
      <button onClick={close}>
        <X />
      </button>
    ) : (
      <small>{review.notes.length}</small>
    )}
  </div>
)
