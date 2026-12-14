import { Button, Dialog, Select } from "@chatgpt-mod/ui"
import { useState } from "react"

import { acceptsLaunch, approvalKey, launchPending } from "../../tracking/board.ts"
import type { ApprovalPolicy } from "../../tracking/preferences.ts"
import { ticketLabel } from "../model.ts"
import { line, stack } from "../presentation.tsx"
import type { ControlsProps } from "./action-options.ts"

const Preview = ({ text }: { text: string }) => (
  <div
    style={{
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
      maxHeight: "50vh",
      overflowY: "auto",
      userSelect: "text",
    }}
  >
    {text}
  </div>
)
const OpenReview = ({ disabled, onOpen }: { disabled: boolean; onOpen: () => void }) => (
  <Button
    size="sm"
    variant="solid"
    color="primary"
    aria-haspopup="dialog"
    disabled={disabled}
    onClick={onOpen}
  >
    Relire la spécification
  </Button>
)
interface ReviewActionsProps {
  disabled: boolean
  confirm: () => void
  close: () => void
  correct: () => void
}
const ReviewActions = ({ disabled, confirm, close, correct }: ReviewActionsProps) => (
  <div style={line}>
    <Button variant="ghost" onClick={close}>
      Fermer
    </Button>
    <Button
      variant="soft"
      disabled={disabled}
      onClick={() => {
        close()
        correct()
      }}
    >
      Demander une correction
    </Button>
    <Button variant="solid" color="primary" disabled={disabled} onClick={confirm}>
      Valider
    </Button>
  </div>
)

export const ReviewApproval = (
  props: ControlsProps & { disabled: boolean; correct: () => void },
) => {
  const { board, view, ticket, progress, disabled } = props
  const [open, setOpen] = useState(false)
  const spec = progress.steps.find(
    (row) => row.label === "Spécification" && row.state === "waiting",
  )
  if (!spec) return null
  const confirm = () => {
    if (disabled || !open || board.view.get() !== view) return
    setOpen(false)
    board.act(ticket.id, "reviewed")
  }
  return (
    <>
      <OpenReview
        disabled={disabled}
        onOpen={() => {
          setOpen(true)
        }}
      />
      <Dialog
        width={730}
        open={open}
        title={"Spécification · " + ticketLabel(ticket)}
        description={"Passage " + String(spec.attempt) + " · Valider autorise le développement."}
        onOpenChange={setOpen}
      >
        <div style={stack}>
          <Preview text={spec.proof?.text ?? spec.evidence} />
          <ReviewActions
            disabled={disabled}
            confirm={confirm}
            close={() => {
              setOpen(false)
            }}
            correct={props.correct}
          />
        </div>
      </Dialog>
    </>
  )
}
const modes = {
  review: "Fiche de relecture",
  manual: "Manuelle",
  automatic: "Automatique sous conditions",
}
export const ApprovalSelection = ({ board, view, ticket, progress }: ControlsProps) => {
  if (board.projectOnly === true || !board.setApproval || ticket.state !== "open") return null
  if (progress.approval) return <small>Approbation · {modes[progress.approval]}</small>
  if (progress.steps.length > 0) return null
  const mode = view.approvals?.get(approvalKey(view.source, ticket))
  return (
    <div style={line}>
      <span>Approbation</span>
      <Select<ApprovalPolicy | "default">
        label="Approbation de ce ticket"
        value={mode ?? "default"}
        disabled={!acceptsLaunch(view) || launchPending(view, ticket.id)}
        options={[
          { value: "default", label: "Projet · " + modes[view.approval ?? "review"] },
          { value: "review", label: modes.review },
          { value: "manual", label: modes.manual },
          { value: "automatic", label: modes.automatic },
        ]}
        onChange={(value) => {
          board.setApproval?.(ticket, value === "default" ? null : value)
        }}
      />
    </div>
  )
}
