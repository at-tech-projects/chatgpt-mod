import { Button, TextArea } from "@chatgpt-mod/ui"
import { useState } from "react"

import type { SaveRow, TicketAction, TicketProgress } from "../../tracking/board.ts"
import { ErrorMessage, line, secondary, stack } from "../presentation.tsx"
import type { ControlsProps } from "./action-options.ts"
import { describeSave, SavedDiff, useSavedView } from "./saves.tsx"

export { SavesPanel } from "./saves.tsx"

type Choice = "restoreSaved" | "discardSaved" | "delegateSaved"
const options: readonly { value: Choice; label: string; effect: string }[] = [
  {
    value: "restoreSaved",
    label: "Reprendre les modifications",
    effect:
      "Le prochain agent trouve ces fichiers dans sa copie, enregistrés sur la branche du ticket.",
  },
  {
    value: "discardSaved",
    label: "Repartir sans",
    effect:
      "Le prochain agent part de la branche sans ces fichiers. La sauvegarde reste consultable.",
  },
  {
    value: "delegateSaved",
    label: "Confier la réconciliation à l’agent",
    effect:
      "Le prochain agent reçoit la commande qui réapplique ces fichiers et règle lui-même les conflits.",
  },
]

/** The save the next development attempt still has to settle. */
export const pendingSave = (progress: TicketProgress): SaveRow | undefined =>
  progress.saves?.find((save) => save.pending === true)

/** Reprendre and Demander une correction ask what becomes of a pending save. */
export const needsChoice = (progress: TicketProgress, action: TicketAction) =>
  (action === "resume" || action === "correct") && pendingSave(progress) !== undefined

const Choices = ({
  chosen,
  conflict,
  choose,
}: {
  readonly chosen: Choice | undefined
  readonly conflict: boolean
  readonly choose: (choice: Choice) => void
}) => (
  <div role="group" aria-label="Travail de la tentative précédente" style={{ ...stack, gap: 6 }}>
    {options.map((option) => {
      const selected = chosen === option.value
      return (
        <div key={option.value} style={{ ...stack, gap: 2 }}>
          <Button
            size="sm"
            aria-pressed={selected}
            variant={selected ? "solid" : "soft"}
            color={selected ? "primary" : "secondary"}
            disabled={option.value === "restoreSaved" && conflict}
            onClick={() => {
              choose(option.value)
            }}
          >
            {option.label}
          </Button>
          <span style={secondary}>{option.effect}</span>
        </div>
      )
    })}
  </div>
)

const DiffToggle = ({ diff }: { readonly diff: ReturnType<typeof useSavedView> }) => {
  const [shown, setShown] = useState(false)
  return (
    <>
      <div style={line}>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setShown(!shown)
          }}
        >
          {shown ? "Masquer les modifications" : "Voir les modifications"}
        </Button>
      </div>
      {shown && <SavedDiff {...diff} />}
    </>
  )
}

const Notes = ({ save, conflict }: { readonly save: SaveRow; readonly conflict: boolean }) => (
  <>
    <span>{describeSave(save)}</span>
    {save.choice === null && (
      <span role="note">L’agent a été interrompu. Choisissez ce que devient ce travail.</span>
    )}
    {conflict && (
      <span role="note">Ces modifications sont en conflit avec la branche du ticket.</span>
    )}
  </>
)

interface ChoiceProps extends ControlsProps {
  readonly action: "resume" | "correct"
  readonly save: SaveRow
  readonly reason: string
  readonly close: () => void
}

export const SavedChoiceForm = (props: ChoiceProps) => {
  const { board, view, ticket, save, action, reason, close } = props
  const [choice, setChoice] = useState<Choice | undefined>(
    save.choice === "restore" ? "restoreSaved" : undefined,
  )
  const [note, setNote] = useState("")
  const diff = useSavedView(board, ticket.id, save.revision)
  const conflict = diff.view?.applies === "conflict"
  const chosen = conflict && choice === "restoreSaved" ? undefined : choice
  const text = note.trim()
  const disabled =
    view.busy || reason !== "" || chosen === undefined || (action === "correct" && text === "")
  const confirm = () => {
    if (disabled || board.view.get() !== view) return
    board.act(ticket.id, chosen, text)
    close()
  }
  return (
    <div style={{ ...stack, overflowWrap: "anywhere" }}>
      <Notes save={save} conflict={conflict} />
      <Choices chosen={chosen} conflict={conflict} choose={setChoice} />
      <DiffToggle diff={diff} />
      {action === "correct" && (
        <TextArea label="Correction demandée" required value={note} onChange={setNote} rows={4} />
      )}
      <ErrorMessage error={reason} />
      <div style={{ ...line, justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={close}>
          Annuler
        </Button>
        <Button color="primary" variant="solid" onClick={confirm} disabled={disabled}>
          Envoyer
        </Button>
      </div>
    </div>
  )
}
