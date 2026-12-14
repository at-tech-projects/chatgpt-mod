import {
  ChatNavigation,
  ConversationState,
  Notifications,
  useActiveChat,
  useReadable,
  useService,
} from "@chatgpt-mod/sdk"
import { Button, cssVar } from "@chatgpt-mod/ui"
import { Effect } from "effect"

import type { Target } from "../../agent/target.ts"
import { currentAttempt, type NativeBoard, requestLabel } from "../../tracking/native-requests.ts"
import { type PanelProps, ticketLabel } from "../model.ts"
import { heading, line, secondary, stack } from "../presentation.tsx"

const Actions = ({ board, target }: { board: NativeBoard; target: Target }) => {
  const navigation = useService(ChatNavigation)
  const { current } = useService(ConversationState)
  const notices = useService(Notifications)
  const valid = () =>
    current.get().chatId === target.chatId &&
    currentAttempt(board.view.get(), target) &&
    board.nativeRequests?.get().some((request) => request.target === target) === true
  const open = () => {
    if (!valid()) return
    Effect.runFork(
      navigation.open({ from: target.chatId, to: target.agentId }).pipe(
        Effect.flatMap((result) =>
          result._tag === "Supported"
            ? Effect.void
            : notices.show({
                tone: "warning",
                title: "Conversation indisponible",
                description: "Retrouvez la demande dans Codex depuis la conversation de l’agent.",
              }),
        ),
      ),
    )
  }
  const inspect = () => {
    if (!valid()) return
    if (target.missionId === undefined) board.openAgent?.(target.ticketId)
    else board.openAgent?.(target.ticketId, target.missionId)
  }
  return (
    <div style={line}>
      <Button size="sm" onClick={open}>
        Ouvrir dans Codex
      </Button>
      {board.openAgent && (
        <Button size="sm" variant="ghost" onClick={inspect}>
          Voir l’agent
        </Button>
      )}
    </div>
  )
}

const Live = ({
  board,
  view,
  source,
}: PanelProps & { source: NonNullable<NativeBoard["nativeRequests"]> }) => {
  const chatId = useActiveChat()
  const requests = useReadable(source)
  const active = requests.filter(
    ({ target }) => target.chatId === chatId && currentAttempt(view, target),
  )
  if (active.length === 0) return null
  return (
    <section aria-label="Demandes de Codex" style={stack}>
      {active.map(({ target, flags, uncertain }) => {
        const ticket = view.tickets.find((item) => item.id === target.ticketId)
        if (!ticket) return null
        return (
          <section
            key={target.jobId}
            aria-label={target.phase + " · " + ticketLabel(ticket)}
            style={{
              ...stack,
              gap: 6,
              padding: 12,
              borderRadius: 10,
              background: cssVar("caution-soft-bg"),
            }}
          >
            <h3 style={heading}>{requestLabel(flags)}</h3>
            <div>
              {ticketLabel(ticket)} · {target.phase} · Passage {target.attempt}
            </div>
            <div style={secondary}>
              {uncertain
                ? "État non confirmé. Vérifiez la carte dans Codex."
                : "Ouvrez la conversation de l’agent et répondez sur la carte de Codex."}{" "}
              Un message à l’agent ne règle pas cette demande.
            </div>
            <Actions board={board} target={target} />
          </section>
        )
      })}
    </section>
  )
}

export const NativeRequests = (props: PanelProps) => {
  const { nativeRequests }: NativeBoard = props.board
  return nativeRequests ? <Live {...props} source={nativeRequests} /> : null
}
