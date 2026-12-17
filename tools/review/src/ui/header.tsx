import {
  ArrowRight,
  CheckCheck,
  ChevronDown,
  Focus,
  HardDrive,
  Hourglass,
  ListChecks,
  Redo2,
  Undo2,
} from "lucide-react"
import { useEffect, useState } from "react"

import type { Shot } from "../model.ts"
import { componentShots, reset } from "./commands.ts"
import { useJournal, type Journal } from "./journal.ts"
import { switchSession } from "./local.ts"
import { Modal } from "./modal.tsx"
import { Sessions } from "./sessions.tsx"
import { Summary } from "./summary.tsx"
import { UsagePanel } from "./usage.tsx"

type Props = { j: Journal; visit: (s: Shot) => void; count: number; open: () => void }
const titles = { sessions: "Mes revues", summary: "Récapitulatif", usage: "Stockage local" }
type Panel = keyof typeof titles
const Undo = ({ j }: { j: Journal }) => {
  const { undo, redo, session, pending } = useJournal(j)
  const locked = session.archived || pending > 0
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (locked || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input,textarea,select,[contenteditable=true],dialog")
      )
        return
      e.preventDefault()
      if (e.shiftKey ? redo : undo) j.act({ kind: e.shiftKey ? "redo" : "undo" })
    }
    window.addEventListener("keydown", key)
    return () => {
      window.removeEventListener("keydown", key)
    }
  }, [locked, j, undo, redo])
  return (
    <div className="undo">
      <button
        aria-label="Annuler"
        title={"Annuler · " + undo}
        disabled={locked || !undo}
        onClick={() => {
          j.act({ kind: "undo" })
        }}
      >
        <Undo2 />
      </button>
      <button
        aria-label="Rétablir"
        title={"Rétablir · " + redo}
        disabled={locked || !redo}
        onClick={() => {
          j.act({ kind: "redo" })
        }}
      >
        <Redo2 />
      </button>
    </div>
  )
}

const SaveStatus = ({ j }: { j: Journal }) => {
  const { pending, error } = useJournal(j)
  if (!error)
    return (
      <small role="status" title={pending ? "Sauvegarde…" : "Sauvegardé"}>
        {pending ? <Hourglass aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}
        {pending ? "Sauvegarde…" : "Sauvegardé"}
      </small>
    )
  return (
    <>
      <button className="alert" title={error} onClick={j.retry}>
        Échec · Réessayer
      </button>
      <a
        download="brouillon.json"
        href={"data:application/json;charset=utf-8," + encodeURIComponent(j.draft())}
      >
        Télécharger le brouillon
      </a>
      <button
        onClick={() => {
          if (confirm(error + " Abandonner les changements non envoyés ?")) j.discard()
        }}
      >
        Recharger
      </button>
    </>
  )
}

const Workspace = ({ j }: { j: Journal }) => {
  const projects = [...new Set(j.sessions.map((s) => s.scope))]
  return (
    <select
      value={j.scope}
      aria-label="Projet"
      disabled={j.snapshot().pending > 0}
      onChange={(e) => {
        const target = j.sessions.find((s) => s.scope === e.target.value && !s.archived)
        if (target) switchSession(target.id)
      }}
    >
      {projects.map((p) => (
        <option key={p}>{p}</option>
      ))}
    </select>
  )
}

export const Reset = ({ j, shot }: { j: Journal; shot: Shot }) => {
  const { pending, session } = useJournal(j)
  const rows = componentShots(j, shot)
  if (session.archived) return <p className="readonly">Revue archivée · Lecture seule</p>
  return (
    <div className="reset">
      <button
        disabled={pending > 0 || !rows.includes(shot)}
        onClick={() => {
          reset(j, [shot], "cette vue")
        }}
      >
        Effacer la vue
      </button>
      <button
        disabled={pending > 0 || rows.length === 0}
        onClick={() => {
          reset(j, rows, "toutes les variantes de " + (shot.component || shot.title))
        }}
      >
        Réinitialiser le composant
      </button>
    </div>
  )
}

export function Header({ j, visit, count, open }: Props) {
  const { session, pending } = useJournal(j)
  const [panel, set] = useState<Panel | null>(null)
  const close = () => {
    set(null)
  }
  return (
    <header>
      <div className="brand">
        <Focus />
        Atelier
      </div>
      <Workspace j={j} />
      <button
        className="session"
        disabled={pending > 0}
        onClick={set.bind(null, "sessions")}
        title="Mes revues"
      >
        <span>{session.name}</span>
        <ChevronDown />
      </button>
      <Undo j={j} />
      <span className="spacer" />
      <SaveStatus j={j} />
      <button title="Stockage local" disabled={pending > 0} onClick={set.bind(null, "usage")}>
        <HardDrive />
      </button>
      <button className="summary-btn" onClick={set.bind(null, "summary")}>
        <ListChecks />
        Récapitulatif
      </button>
      <button className="primary" disabled={!count || pending > 0} onClick={open}>
        Exporter{count ? " · " + String(count) : ""}
        <ArrowRight />
      </button>
      {panel && <PanelView {...{ panel, j, close, visit }} />}
    </header>
  )
}

function PanelView({
  panel,
  j,
  close,
  visit,
}: {
  panel: Panel
  j: Journal
  close: () => void
  visit: Props["visit"]
}) {
  return (
    <Modal title={titles[panel]} close={close}>
      {panel === "sessions" && <Sessions j={j} />}
      {panel === "usage" && <UsagePanel />}
      {panel === "summary" && (
        <Summary
          j={j}
          visit={(s) => {
            close()
            visit(s)
          }}
        />
      )}
    </Modal>
  )
}
