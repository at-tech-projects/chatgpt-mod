import { useState } from "react"

import { content } from "../core/timeline.ts"
import { labels, decisions, type Shot, type Entry } from "../model.ts"
import { reset } from "./commands.ts"
import { useJournal, type Journal } from "./journal.ts"

type Props = { j: Journal; visit: (s: Shot) => void }
type Line = { shot: Shot; entry: Entry }
const matching = ({ shot: s, entry: e }: Line, query: string, status: string) => {
  const r = e.review
  const text = [s.title, s.folder, s.theme, ...r.notes.map((n) => n.body)].join(" ").toLowerCase()
  if (!text.includes(query.toLowerCase())) return false
  if (status === "unseen") return !content(r)
  if (!content(r)) return false
  if (status === "notes") return r.notes.length > 0
  if (status === "old") return s.hash !== e.hash
  if (status === "excluded") return r.excluded === true
  return status === "all" || status === r.decision
}

const SummaryRow = ({
  line,
  visit,
  checked,
  toggle,
  j,
}: Props & { line: Line; checked: boolean; toggle: () => void }) => {
  const { shot: s, entry: e } = line
  const { review: r } = e
  const stale = s.hash !== e.hash
  return (
    <div className="summary-row">
      <input
        aria-label={"Sélectionner " + s.title}
        type="checkbox"
        checked={checked}
        disabled={!content(r)}
        onChange={toggle}
      />
      <div>
        <button className="link" onClick={visit.bind(null, s)}>
          {s.title} ↗
        </button>
        <small>
          {s.folder} · {s.theme === "light" ? "clair" : s.theme === "dark" ? "sombre" : "standard"}{" "}
          · {s.isolated ? "isolé" : "contexte"} {stale ? "· ancienne capture" : ""}{" "}
          {r.excluded === true ? "· exclu" : ""}
        </small>
        {r.notes.map((n) => (
          <p key={n.id}>
            <b>
              {n.priority}
              {n.both ? " · deux thèmes" : ""}
            </b>{" "}
            {n.body || "Sans texte"}
          </p>
        ))}
      </div>
      <span className={r.decision}>{labels[r.decision]}</span>
      <button
        title="Réinitialiser la vue"
        disabled={j.snapshot().session.archived || !content(r)}
        onClick={reset.bind(null, j, [s], s.title, false)}
      >
        Effacer
      </button>
    </div>
  )
}

const Stats = ({ lines, j }: { lines: Line[]; j: Journal }) => {
  const done = lines.filter(
    (l) => l.entry.review.decision !== "pending" && l.entry.hash === l.shot.hash,
  )
  return (
    <div className="stats">
      <strong>
        {done.length} / {j.shots.length} examinés
      </strong>
      {decisions.slice(1).map((d) => (
        <span key={d}>
          {labels[d]} · {done.filter((l) => l.entry.review.decision === d).length}
        </span>
      ))}
      <strong>Commentaires · {lines.reduce((n, l) => n + l.entry.review.notes.length, 0)}</strong>
    </div>
  )
}
const Actions = ({ j, rows, clear }: { j: Journal; rows: Shot[]; clear: () => void }) => {
  const ids = rows.map((s) => s.id)
  const count = Object.values(j.snapshot().entries).filter((e) => content(e.review)).length
  return (
    <div className="row batch">
      <button
        disabled={ids.length === 0}
        onClick={() => {
          j.act({ kind: "exclude", ids })
          clear()
        }}
      >
        Exclure de l’export
      </button>
      <button
        disabled={ids.length === 0}
        onClick={() => {
          j.act({ kind: "include", ids })
          clear()
        }}
      >
        Inclure
      </button>
      <button
        disabled={ids.length === 0}
        onClick={() => {
          reset(j, rows, "la sélection")
          clear()
        }}
      >
        Effacer ({rows.length})
      </button>
      <button
        className="danger"
        disabled={!count}
        onClick={() => {
          reset(j, [], "toute la revue", true)
          clear()
        }}
      >
        Réinitialiser toute la revue
      </button>
    </div>
  )
}

export const Summary = (props: Props) => {
  const { j } = props
  const { session, pending } = useJournal(j)
  const [query, search] = useState("")
  const [status, filter] = useState("all")
  const [selected, pick] = useState<string[]>([])
  const lines = summaryLines(j)
  const visible = lines.filter((l) => matching(l, query, status))
  const rows = visible
    .filter((l) => content(l.entry.review))
    .map((l) => l.shot)
    .filter((s) => selected.includes(s.id))
  return (
    <>
      <p>
        {session.name} · Les deux thèmes et modes de rendu sont regroupés ici. Ouvre une vue pour
        corriger ses retours.
      </p>
      <Stats lines={lines} j={j} />
      <Filter {...{ query, search, status, filter, visible, rows, pick }} />
      <div className="summary-list">
        {visible.length === 0 && <p>Aucun retour pour cette sélection.</p>}
        {visible.map((line) => (
          <SummaryRow
            {...props}
            key={line.shot.id}
            line={line}
            checked={selected.includes(line.shot.id)}
            toggle={() => {
              const id = line.shot.id
              pick(selected.includes(id) ? selected.filter((v) => v !== id) : [...selected, id])
            }}
          />
        ))}
      </div>
      <fieldset disabled={session.archived || pending > 0}>
        <Actions
          j={j}
          rows={rows}
          clear={() => {
            pick([])
          }}
        />
      </fieldset>
    </>
  )
}

type FilterProps = {
  query: string
  search: (v: string) => void
  status: string
  filter: (v: string) => void
  visible: Line[]
  rows: Shot[]
  pick: (ids: string[]) => void
}
const Filter = (props: FilterProps) => {
  const { query, search, status, filter, visible, rows, pick } = props
  return (
    <div className="row filters">
      <input
        type="search"
        placeholder="Rechercher un commentaire ou une vue"
        value={query}
        onChange={(e) => {
          search(e.target.value)
        }}
      />
      <select
        aria-label="Filtrer les retours"
        value={status}
        onChange={(e) => {
          filter(e.target.value)
        }}
      >
        <option value="all">Tous les retours</option>
        {decisions.map((d) => (
          <option key={d} value={d}>
            {labels[d]}
          </option>
        ))}
        <option value="unseen">Sans retour</option>
        <option value="notes">Commentaires</option>
        <option value="old">Anciennes captures</option>
        <option value="excluded">Exclus</option>
      </select>
      <button
        disabled={status === "unseen"}
        onClick={() => {
          pick(rows.length === visible.length ? [] : visible.map((l) => l.shot.id))
        }}
      >
        {rows.length === visible.length ? "Désélectionner" : "Tout sélectionner"}
      </button>
    </div>
  )
}

function summaryLines(j: Journal) {
  const { entries } = j.snapshot()
  return j.shots.map((shot) => ({
    shot,
    entry: entries[shot.id] ?? {
      revision: 0,
      hash: shot.hash,
      time: "",
      review: { decision: "pending" as const, notes: [] },
    },
  }))
}
