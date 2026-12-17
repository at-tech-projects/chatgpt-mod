import {
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  MessageCircle,
  Search,
  SlidersHorizontal,
} from "lucide-react"
import { useState } from "react"

import { decisions, labels, type Shot } from "../model.ts"
import type { Journal } from "./journal.ts"
import { last } from "./local.ts"

export type Filters = {
  isolated: boolean
  plugin: string
  term: string
  status: string
  theme: string
}
export const filters = (shots: Shot[]): Filters => {
  const params = new URLSearchParams(location.search)
  const id = last()
  const first =
    shots.find(
      (s) => s.id === id && (!params.has("plugin") || s.plugin === params.get("plugin")),
    ) ??
    shots.find((s) => s.plugin === params.get("plugin")) ??
    shots[0]
  return {
    isolated: first?.isolated === true || (params.get("mode") === "solo" && first?.paired === true),
    plugin: first?.plugin ?? "",
    term: "",
    status: "all",
    theme: first?.theme ?? "dark",
  }
}
const fold = (s: string) => s.toLowerCase().normalize("NFD").replaceAll(/\p{M}/gu, "")
export const subset = (shots: Shot[], f: Filters, j: Journal) =>
  shots.filter((s) => {
    if (s.isolated !== f.isolated || s.plugin !== f.plugin || s.theme !== f.theme) return false
    if (!fold(s.folder + " " + s.title + " " + s.file).includes(fold(f.term))) return false
    const review = j.read(s)
    return (
      f.status === "all" ||
      f.status === review.decision ||
      (f.status === "notes" && review.notes.length > 0)
    )
  })

interface Props {
  j: Journal
  list: Shot[]
  active: Shot
  go: (s: Shot) => void
  f: Filters
  set: (f: Filters) => void
}
export const Navigation = (props: Props) => {
  const { list, f, set, j } = props
  const groups = Object.groupBy(list, (s) => s.folder.split("/")[0] ?? "")
  const scoped = j.shots.filter(
    (s) => s.isolated === f.isolated && s.plugin === f.plugin && s.theme === f.theme,
  )
  const done = scoped.filter((s) => j.read(s).decision !== "pending").length
  return (
    <aside className="nav">
      <Filter {...props} />
      <nav>
        {Object.entries(groups).map(([name, group]) => (
          <Group {...props} key={name} name={name} items={group ?? []} />
        ))}
        {list.length === 0 && (
          <p>
            Aucun résultat.{" "}
            <button
              onClick={() => {
                set({ ...f, term: "", status: "all" })
              }}
            >
              Réinitialiser
            </button>
          </p>
        )}
      </nav>
      <div className="progress">
        <div>
          Progression{" "}
          <b>
            {done} / {scoped.length}
          </b>
        </div>
        <progress value={done} max={scoped.length || 1} />
      </div>
    </aside>
  )
}

const Group = ({ name, items, active, j, go }: Props & { name: string; items: Shot[] }) => {
  const [closed, toggle] = useState(false)
  return (
    <section>
      <button
        className="group"
        onClick={() => {
          toggle(!closed)
        }}
        aria-expanded={!closed}
      >
        {closed ? <ChevronRight /> : <ChevronDown />}
        {name}
        <small>{items.length}</small>
      </button>
      {!closed &&
        items.map((s) => {
          const r = j.read(s)
          return (
            <button
              className={"item " + r.decision}
              key={s.id}
              aria-current={s.id === active.id}
              onClick={() => {
                go(s)
              }}
              title={s.title + " · " + s.folder}
            >
              {r.decision === "approved" ? <Check /> : <Circle />}
              <span>
                {s.title.split(" · ")[0]}
                <small>{s.title.split(" · ").slice(1).join(" · ") || s.folder}</small>
              </span>
              {r.notes.length > 0 && <MessageCircle />}
            </button>
          )
        })}
    </section>
  )
}

const Filter = ({ f, set, list }: Props) => (
  <div className="filter">
    <label>
      <Search size={16} />
      <input
        aria-label="Rechercher"
        type="search"
        placeholder="Rechercher une vue"
        value={f.term}
        onChange={(e) => {
          set({ ...f, term: e.target.value })
        }}
      />
    </label>
    <label>
      <SlidersHorizontal size={15} />
      <select
        aria-label="Filtrer par décision"
        value={f.status}
        onChange={(e) => {
          set({ ...f, status: e.target.value })
        }}
      >
        <option value="all">Toutes les vues</option>
        {decisions.map((d) => (
          <option key={d} value={d}>
            {labels[d]}
          </option>
        ))}
        <option value="notes">Avec commentaires</option>
      </select>
      <span>{list.length}</span>
    </label>
  </div>
)
