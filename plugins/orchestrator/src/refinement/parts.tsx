import { Button, Checkbox, TextArea, TextField } from "@chatgpt-mod/ui"

import { ticketLabel, ticketNumber } from "../views/model.ts"
import { ErrorMessage, line, secondary, stack } from "../views/presentation.tsx"
import { proposal, split } from "./guidance.ts"
import { linksFor, matchesPart, planError, remaining } from "./plan.ts"
import { type Part, replacePart, started } from "./state.ts"
import { suggested } from "./suggest.ts"
import type { Fields } from "./use-sheet.ts"

const Recovery = ({ state, view, save, index, busy }: Fields & { index: number }) => {
  const pending = view.library?.book.pending !== undefined
  const matches = view.tickets.filter((t) => matchesPart(state, index, t, view))
  return (
    <div style={stack}>
      <strong>Création à vérifier dans la source</strong>
      {pending ? (
        "Résolvez d’abord les liens dans Détails du projet."
      ) : (
        <>
          {matches.map((ticket) => (
            <Button
              key={ticket.id}
              disabled={busy}
              onClick={() => {
                save(
                  replacePart(state, index, {
                    pending: false,
                    createdId: ticket.id,
                    confirmedLinks: linksFor(state, index),
                  }),
                )
              }}
            >
              Confirmer {ticketLabel(ticket)} et ses liens
            </Button>
          ))}
          <Button
            disabled={busy || matches.length > 0}
            onClick={() => {
              save(replacePart(state, index, { pending: false }))
            }}
          >
            J’ai vérifié que ce ticket n’existe pas
          </Button>
        </>
      )}
    </div>
  )
}

interface PartProps {
  part: Part
  number: string
  busy: boolean
  patch: (value: Partial<Part>) => void
}

const PartFields = ({ part, number, busy, patch }: PartProps) => (
  <>
    <TextField
      label={"Titre " + number}
      value={part.title}
      maxLength={256}
      disabled={busy}
      onChange={(title) => {
        patch({ title })
      }}
    />
    <TextArea
      label={"Description " + number}
      rows={3}
      value={part.body}
      maxLength={65536}
      disabled={busy}
      onChange={(body) => {
        patch({ body })
      }}
    />
  </>
)
// A prerequisite the model named but no earlier row matches must be checked by a person.
const Prerequisites = ({ part, number, busy, patch, priors }: PartProps & { priors: Part[] }) => (
  <>
    {part.unresolved !== undefined && part.unresolved !== "" && (
      <Checkbox
        disabled={busy}
        checked={false}
        onCheckedChange={() => {
          patch({ unresolved: "" })
        }}
      >
        J’ai vérifié les prérequis non reconnus · {part.unresolved}
      </Checkbox>
    )}
    {priors.map((prior, i) => (
      <Checkbox
        key={i}
        disabled={busy}
        checked={part.depends.includes(i)}
        onCheckedChange={(checked) => {
          patch({ depends: checked ? [...part.depends, i] : part.depends.filter((n) => n !== i) })
        }}
      >
        Prérequis de {number} · {String(i + 1)} {prior.title}
      </Checkbox>
    ))}
  </>
)

const Row = (props: Fields & { part: Part; index: number }) => {
  const { state, change, part, index, busy } = props
  const patch = (value: Partial<Part>) => {
    change(replacePart(state, index, value))
  }
  const number = String(index + 1)
  if (part.createdId !== null)
    return (
      <strong>
        {ticketNumber(part.createdId)} · {part.title} · Créé
      </strong>
    )
  if (part.pending)
    return (
      <div style={stack}>
        {part.title}
        <Recovery {...props} />
      </div>
    )
  return (
    <div style={stack}>
      <Checkbox
        disabled={busy}
        checked={part.selected}
        onCheckedChange={(selected) => {
          patch({ selected })
        }}
      >
        Retenir le résultat {number}
      </Checkbox>
      <PartFields {...{ part, number, busy, patch }} />
      <Prerequisites {...{ part, number, busy, patch }} priors={state.parts.slice(0, index)} />
    </div>
  )
}

const Offer = ({ state, busy, change }: Fields) => {
  const { parts: suggestions, plan } = suggested(state)
  return (
    <div style={stack}>
      {suggestions.length > 1 && (
        <strong>
          Découpage conseillé · Vérifiez les résultats et les prérequis proposés avant de les créer.
        </strong>
      )}
      <Button
        disabled={busy}
        onClick={() => {
          change(
            suggestions.length > 1
              ? { ...state, parts: suggestions, ...(plan === undefined ? {} : { plan }) }
              : { ...state, parts: split(state, ["", ""]) },
          )
        }}
      >
        {suggestions.length > 1 ? "Examiner le découpage" : "Découper en tickets"}
      </Button>
    </div>
  )
}
const Preview = ({ state }: Pick<Fields, "state">) => (
  <details>
    <summary>Relire le besoin et les décisions</summary>
    <div style={{ whiteSpace: "pre-wrap" }}>{proposal(state)}</div>
  </details>
)
export const Parts = (props: Fields & { create: () => void; blocked: boolean }) => {
  const { state, change, create, busy, blocked } = props
  const count = state.parts.filter(remaining).length
  const error = planError(state)
  if (state.parts.length === 0) return <Offer {...props} />
  return (
    <section aria-label="Découpage" style={stack}>
      <Preview state={state} />
      <span style={secondary}>
        {state.target
          ? "Chaque résultat sera un sous-ticket du ticket choisi."
          : "Les résultats seront reliés au premier ticket créé."}{" "}
        Un lien ne bloque pas le travail. Choisissez les prérequis parmi les résultats précédents.
      </span>
      {state.parts.map((part, index) => (
        <Row {...props} key={index} part={part} index={index} />
      ))}
      <ErrorMessage error={error} />
      <div style={line}>
        {!started(state) && (
          <Button
            disabled={busy}
            onClick={() => {
              const { plan: _plan, ...need } = state
              change({ ...need, parts: [] })
            }}
          >
            Revenir au besoin
          </Button>
        )}
        <Button
          disabled={busy}
          onClick={() => {
            change({ ...state, parts: [...state.parts, ...split(state, [""])] })
          }}
        >
          Ajouter un résultat
        </Button>
        <Button
          color="primary"
          variant="solid"
          disabled={busy || blocked || !!error || count === 0}
          onClick={create}
        >
          Créer la sélection ({String(count)})
        </Button>
      </div>
    </section>
  )
}
