import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Button, TextArea } from "@chatgpt-mod/ui"
import { useState } from "react"

import { line, secondary, stack } from "../views/presentation.tsx"
import { Decision } from "./decision.tsx"
import { guide, proposal } from "./guidance.ts"
import { Parts } from "./parts.tsx"
import { engaged, parentTicket } from "./plan.ts"
import { Target } from "./target.tsx"
import type { Fields } from "./use-sheet.ts"

const labels = {
  idea: "Besoin",
  outcome: "Résultat attendu",
  scope: "Périmètre et limites",
  criteria: "Exemples et critères",
  decisions: "Décisions retenues",
  questions: "Questions ouvertes",
  deferred: "Idées différées",
} as const

const Inputs = ({ state, busy, change, seed }: Fields & { seed: Fields["state"] }) => (
  <div style={stack}>
    <strong>{guide(state)}</strong>
    {seed.idea && !state.idea.includes(seed.idea) && (
      <Button
        disabled={busy}
        onClick={() => {
          change({
            ...state,
            idea: [state.idea, seed.idea].filter(Boolean).join("\n\n"),
            origin: [state.origin, seed.origin].join(" · "),
            target: seed.target ?? state.target,
          })
        }}
      >
        {seed.target
          ? "Reprendre la suggestion pour " + seed.target.title
          : "Ajouter la suggestion au besoin"}
      </Button>
    )}
    {(["idea", "outcome", "scope", "criteria", "decisions", "questions", "deferred"] as const).map(
      (key) => (
        <TextArea
          key={key}
          label={labels[key]}
          value={state[key]}
          rows={key === "idea" ? 3 : 2}
          disabled={busy}
          onChange={(value) => {
            change({ ...state, [key]: value })
          }}
        />
      ),
    )}
    <Decision {...{ state, change, busy }} />
    <details>
      <summary>Relire la proposition</summary>
      <div style={{ whiteSpace: "pre-wrap" }}>{proposal(state)}</div>
    </details>
  </div>
)

interface Props extends Fields {
  seed: Fields["state"]
  create: () => void
  review: (ticket?: TrackerTicket) => void
}

const Transfer = ({ state, view, review, busy }: Props) => {
  const ticket = parentTicket(state, view)
  const active = ticket !== undefined && engaged(view, ticket.id)
  const disabled =
    busy || !state.idea.trim() || (!!state.target && !ticket) || !!view.library?.book.pending
  return (
    <div style={stack}>
      {active && (
        <span>
          Travail engagé. Pour remplacer l’objectif, arrêtez le travail et attendez la confirmation.
          Une extension indépendante peut être liée.
        </span>
      )}
      <div style={line}>
        {ticket && (
          <Button
            disabled={disabled || active}
            onClick={() => {
              review(ticket)
            }}
          >
            Compléter dans l’éditeur
          </Button>
        )}
        <Button
          color="primary"
          variant="solid"
          disabled={disabled}
          onClick={() => {
            review()
          }}
        >
          {ticket ? "Préparer un ticket lié" : "Relire dans l’éditeur"}
        </Button>
      </div>
    </div>
  )
}

const Reset = ({ busy, save }: Fields) => {
  const [confirm, set] = useState(false)
  return (
    <div style={line}>
      <Button
        disabled={busy}
        variant="ghost"
        onClick={() => {
          set(!confirm)
        }}
      >
        {confirm ? "Annuler" : "Abandonner la fiche"}
      </Button>
      {confirm && (
        <Button
          color="danger"
          disabled={busy}
          onClick={() => {
            save(null)
          }}
        >
          Effacer la fiche locale
        </Button>
      )}
    </div>
  )
}

const Summary = (props: Props) => {
  const { state, busy, save, view } = props
  const complete = state.conversion !== null && state.parts.length === 0
  if (state.paused)
    return (
      <div style={stack}>
        <strong>Fiche en pause</strong>
        {state.idea}
        <Button
          disabled={busy}
          onClick={() => {
            save({ ...state, paused: false })
          }}
        >
          Reprendre la fiche
        </Button>
        <Reset {...props} />
      </div>
    )
  return (
    <div style={stack}>
      <strong>
        {complete ? "Conversion confirmée" : "Écriture à vérifier · " + state.pendingTitle}
      </strong>
      <div style={{ whiteSpace: "pre-wrap" }}>{proposal(state)}</div>
      <ContinueInChat {...props} />
      {state.pendingTitle !== null && (
        <Button
          disabled={busy || !!view.library?.book.pending}
          onClick={() => {
            save({ ...state, pendingTitle: null })
          }}
        >
          J’ai vérifié que l’écriture n’a pas eu lieu
        </Button>
      )}
      <Reset {...props} />
    </div>
  )
}

const ContinueInChat = ({ view, board, state, busy }: Fields) => {
  const text = proposal(state)
  if (!board.insertNeed || !text.trim() || state.pendingTitle !== null) return null
  return (
    <Button
      variant="ghost"
      disabled={busy}
      onClick={() => {
        if (board.view.get() === view)
          board.insertNeed?.("Reprenons ce besoin. Voici ma synthèse provisoire.\n\n" + text)
      }}
    >
      Insérer la synthèse dans le brouillon du chat
    </Button>
  )
}
export const Form = (props: Props) => {
  const { state, view, busy, save } = props
  const waiting = state.parts.some((p) => p.pending)
  const blocked = !!view.library?.book.pending || (!!state.target && !parentTicket(state, view))
  if (state.paused || state.pendingTitle !== null || (state.conversion && state.parts.length === 0))
    return <Summary {...props} />
  return (
    <div style={stack}>
      <div style={line}>
        <Button
          disabled={busy}
          onClick={() => {
            save(state)
          }}
        >
          Enregistrer la fiche
        </Button>
        <Button
          disabled={busy || waiting}
          onClick={() => {
            save({ ...state, paused: true })
          }}
        >
          Mettre de côté
        </Button>
      </div>
      <span style={secondary}>
        {state.origin} · Une seule fiche locale pour ce chat et cette source.
      </span>
      <ContinueInChat {...props} />
      <Target {...props} />
      {state.parts.length === 0 && <Inputs {...props} />}
      <Parts {...props} blocked={blocked} />
      {state.parts.length === 0 && <Transfer {...props} />}
      <Reset {...props} />
    </div>
  )
}
