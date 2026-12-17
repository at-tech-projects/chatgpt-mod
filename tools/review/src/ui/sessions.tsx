import { Schema } from "effect"
import { useState } from "react"

import { Session, type Manage } from "../core/contracts.ts"
import type { Journal } from "./journal.ts"
import { post, switchSession, draftKey, positionKey } from "./local.ts"

type Kind = Manage["kind"]
const names = {
  create: "Nouvelle revue",
  duplicate: "Dupliquer",
  rename: "Renommer",
  archive: "Archiver",
  restore: "Restaurer",
  delete: "Supprimer",
}
const command = async (s: Session, kind: Kind, name: string) => {
  const response = await post(
    "/sessions",
    JSON.stringify({ session: s.id, revision: s.revision, kind, name }),
  )
  if (!response.ok)
    throw new Error(
      "Impossible de modifier la session. Recharge la page et vérifie qu’il reste une revue active.",
    )
  const result = Schema.decodeUnknownSync(Session)(await response.json())
  if (kind === "delete") {
    localStorage.removeItem(draftKey(s.id))
    localStorage.removeItem(positionKey(s.id))
  }
  switchSession(result.id)
}
type Edit = (s: Session, kind: Kind) => void
const SessionRow = ({
  s,
  current,
  edit,
  last,
}: {
  s: Session
  current: boolean
  edit: Edit
  last: boolean
}) => (
  <div className={"session-row" + (current ? " current" : "")}>
    <div>
      <strong>{s.name}</strong> {current && <small>Ouverte</small>}{" "}
      {s.archived && <small>Archivée</small>}
      <small>
        {new Date(s.updated).toLocaleString("fr-FR")} · v{s.revision}
      </small>
    </div>
    {!current && <button onClick={switchSession.bind(null, s.id)}>Ouvrir</button>}
    {(["rename", "duplicate", s.archived ? "restore" : "archive", "delete"] as const).map(
      (kind) => (
        <button
          key={kind}
          className={kind === "delete" ? "danger" : ""}
          disabled={
            (s.archived && kind === "rename") || (last && (kind === "archive" || kind === "delete"))
          }
          onClick={edit.bind(null, s, kind)}
        >
          {names[kind]}
        </button>
      ),
    )}{" "}
  </div>
)

export const Sessions = ({ j }: { j: Journal }) => {
  const active = j.snapshot().session
  const list = j.sessions
    .filter((s) => s.scope === j.scope)
    .map((s) => (s.id === active.id ? active : s))
  const { error, busy, edit } = useEdit(list.length)
  return (
    <>
      <p>
        Les revues de {j.scope} partagent les captures. Chaque revue conserve ses propres décisions,
        commentaires et annulations.
      </p>
      <fieldset disabled={busy}>
        <button
          className="primary"
          onClick={() => {
            edit(active, "create")
          }}
        >
          + Nouvelle revue
        </button>
        {error && <p role="alert">{error}</p>}
        {list.map((s) => (
          <SessionRow
            key={s.id}
            s={s}
            edit={edit}
            current={s.id === active.id}
            last={!s.archived && list.filter((t) => !t.archived).length === 1}
          />
        ))}
      </fieldset>
      <small>
        Garde au moins une revue active. Dupliquer reprend les retours sans la pile d’annulation.
      </small>
    </>
  )
}

function useEdit(length: number) {
  const [error, fail] = useState("")
  const [busy, wait] = useState(false)
  const edit: Edit = (s, kind) => {
    let name = s.name
    if (
      kind === "delete" &&
      !confirm("Supprimer définitivement « " + name + " » et tout son historique ?")
    )
      return
    if (kind === "rename" || kind === "duplicate" || kind === "create") {
      const value = prompt(
        names[kind],
        kind === "create"
          ? "Revue " + String(length + 1)
          : kind === "duplicate"
            ? name + " · copie"
            : name,
      )
      if (value === null) return
      name = value.trim()
      if (!name || name.length > 80) {
        fail("Choisis un nom de 1 à 80 caractères.")
        return
      }
    }
    wait(true)
    void command(s, kind, name).catch((e) => {
      wait(false)
      fail(String(e))
    })
  }
  return { error, busy, edit }
}
