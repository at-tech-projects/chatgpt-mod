import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { useState } from "react"

import { itemsFor, ticketLabel } from "../views/model.ts"
import { ErrorMessage, line, stack } from "../views/presentation.tsx"
import { parentTicket } from "./plan.ts"
import { reference, started } from "./state.ts"
import type { Fields } from "./use-sheet.ts"

const Options = ({
  options,
  set,
  busy,
}: {
  options: ReturnType<typeof itemsFor>
  set: (t: TrackerTicket) => void
  busy: boolean
}) => (
  <div style={line}>
    {options.map(({ ticket: t }) => (
      <Button
        key={t.id}
        disabled={busy}
        onClick={() => {
          set(t)
        }}
      >
        {ticketLabel(t)}
      </Button>
    ))}
  </div>
)

export const Target = ({ state, busy, view, change, board }: Fields) => {
  const [choosing, choose] = useState(false)
  const ticket = parentTicket(state, view)
  const options = itemsFor(view).filter(({ ticket: t }) => t.state === "open" && t.version !== "")
  const set = (next?: TrackerTicket) => {
    change({ ...state, target: next ? reference(next) : null })
    choose(false)
  }
  return (
    <div style={stack}>
      <div style={line}>
        {state.target ? "Ticket de départ · " + state.target.title : "Nouveau besoin"}
        {!started(state) && options.length > 0 && (
          <Button
            disabled={busy}
            size="sm"
            onClick={() => {
              choose(!choosing)
            }}
          >
            {state.target ? "Changer de ticket" : "Partir d’un ticket"}
          </Button>
        )}
        {state.target && !started(state) && (
          <Button
            disabled={busy}
            size="sm"
            onClick={() => {
              set()
            }}
          >
            Détacher
          </Button>
        )}
      </div>
      {choosing && <Options {...{ options, set, busy }} />}
      {view.more && (
        <Button onClick={board.loadMore} disabled={busy}>
          Charger plus de tickets
        </Button>
      )}
      {state.target && <Original ticket={ticket} />}
    </div>
  )
}

const Original = ({ ticket }: { ticket: TrackerTicket | undefined }) =>
  ticket ? (
    <details>
      <summary>Relire le ticket initial</summary>
      <div style={{ whiteSpace: "pre-wrap" }}>{ticket.body}</div>
    </details>
  ) : (
    <ErrorMessage error="Version modifiée ou indisponible. Vérifiez le ticket avant de le sélectionner à nouveau." />
  )
