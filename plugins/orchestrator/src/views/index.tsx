import { useReadable } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { useRef } from "react"

import { type BoardProps, countLabel, waitingKind } from "./model.ts"

export { Preferences } from "./settings/project-settings.tsx"
export { RootSummary } from "./tracking/root-summary.tsx"
export { Inspector } from "./tracking/inspector.tsx"
export { NewChatSwitch } from "./settings/new-chat.tsx"
export { Overview } from "./tracking/overview.tsx"

type ToggleProps = { readonly expanded?: boolean | undefined; readonly onOpen: () => void }

// On a newly selected chat the title bar can receive a mouse press and release
// without a click. Complete that gesture on release, keeping native keyboard activation.
export const TrackingButton = ({
  expanded,
  onOpen,
  children,
}: ToggleProps & { children?: string }) => {
  const pointer = useRef<number | null>(null)
  const released = useRef(false)
  const cancel = () => {
    pointer.current = null
  }
  return (
    <Button
      size={children === undefined ? "sm" : "xs"}
      variant="ghost"
      color={children === undefined ? "primary" : "secondary"}
      icon="sidebar"
      selected={expanded === true}
      title={expanded === true ? "Fermer le suivi" : "Afficher le suivi de cette discussion"}
      aria-expanded={expanded}
      onPointerDown={(event) => {
        released.current = false
        pointer.current =
          event.pointerType === "mouse" && event.button === 0 && !event.ctrlKey
            ? event.pointerId
            : null
      }}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onPointerUp={(event) => {
        if (pointer.current !== event.pointerId || event.button !== 0) return
        cancel()
        released.current = true
        onOpen()
      }}
      onClick={(event) => {
        if (!released.current || event.detail === 0) onOpen()
        released.current = false
      }}
    >
      {children ?? "Orchestrator"}
    </Button>
  )
}

type SummaryProps = BoardProps & ToggleProps

export const Summary = ({ board, expanded, onOpen }: SummaryProps) => {
  const { progress } = useReadable(board.view)
  const kinds = progress.map(waitingKind)
  const questions = kinds.filter((kind) => kind === "question").length
  const waiting = kinds.length - questions - kinds.filter((kind) => kind === undefined).length
  const running = progress.filter(({ state }) => state === "active").length
  const pending = [
    waiting > 0 ? String(waiting) + " à valider" : "",
    questions > 0 ? countLabel(questions, "question", "questions") : "",
  ].filter(Boolean)
  const label =
    pending.length > 0 ? pending.join(" · ") : running > 0 ? String(running) + " en cours" : "Suivi"
  return (
    <TrackingButton expanded={expanded} onOpen={onOpen}>
      {label}
    </TrackingButton>
  )
}
