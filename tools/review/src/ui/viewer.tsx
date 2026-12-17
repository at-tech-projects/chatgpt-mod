import { ChevronLeft, ChevronRight, Moon, Sun } from "lucide-react"
import { useState } from "react"

import type { Zone } from "../model.ts"
import { Reset } from "./header.tsx"
import { Notes } from "./notes.tsx"
import type { Selection } from "./selection.ts"
import { Stage } from "./stage.tsx"
function useNoteSelection() {
  const [selected, select] = useState("")
  const [history, show] = useState(false)
  const focus = (id: string) => {
    show(false)
    select(id)
  }
  return { selected, focus, history, show }
}

export function Viewer(props: Selection) {
  const { j, active: s } = props
  const review = j.read(s)
  const { selected, focus, history, show } = useNoteSelection()
  const save = (value: typeof review, mode?: "restore") => {
    j.update(s, value, mode)
  }
  const add = (zone: Zone | null) => {
    if (j.snapshot().locked) return
    const id = crypto.randomUUID()
    save({
      ...review,
      notes: [...review.notes, { id, zone, body: "", priority: "Normale", both: false }],
    })
    focus(id)
  }
  return (
    <>
      <main>
        <Title {...props} />
        <Stage
          change={() => {
            props.set({ ...props.f, status: "all", isolated: !s.isolated })
          }}
          shot={s}
          notes={review.notes}
          add={add}
          selected={selected}
          focus={focus}
        />
      </main>
      <Notes
        history={history}
        show={show}
        revision={j.snapshot().session.revision}
        reset={<Reset j={j} shot={s} />}
        archived={j.snapshot().locked}
        shot={s}
        review={review}
        selected={selected}
        focus={focus}
        save={save}
        add={() => {
          add(null)
        }}
        previous={j.snapshot().entries[s.id]}
      />
    </>
  )
}

const themeLabel = (t: string) =>
  t === "default" ? "Sans thème" : t === "light" ? "Clair" : "Sombre"
const themeIcon = (t: string) => (t === "default" ? "Standard" : t === "light" ? <Sun /> : <Moon />)
function Title({ j, active: s, move, list, set, f }: Selection) {
  const themes = new Set(j.shots.filter((t) => t.plugin === s.plugin).map((t) => t.theme))
  return (
    <div className="titlebar">
      <div className="name">
        <small>{s.folder}</small>
        <h1>{s.title}</h1>
      </div>
      <div className="switch">
        {["light", "dark", "default"]
          .filter((t) => themes.has(t))
          .map((t) => (
            <button
              key={t}
              title={themeLabel(t)}
              aria-pressed={s.theme === t}
              onClick={() => {
                set({ ...f, theme: t })
              }}
            >
              {themeIcon(t)}
            </button>
          ))}
      </div>
      <div className="pager">
        <button
          title="Précédent"
          onClick={() => {
            move(-1)
          }}
        >
          <ChevronLeft />
        </button>
        <span>
          {list.indexOf(s) + 1} / {list.length}
        </span>
        <button
          title="Suivant"
          onClick={() => {
            move(1)
          }}
        >
          <ChevronRight />
        </button>
      </div>
    </div>
  )
}
