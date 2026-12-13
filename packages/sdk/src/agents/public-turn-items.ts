import type { ChatItem } from "../chat/conversation.ts"
import type { SessionTurn } from "../sessions/sessions.ts"

type Message = Extract<ChatItem, { kind: "agent-message" }>
type Command = Extract<ChatItem, { kind: "command" }>
export type PublicTurnItem = Message | (Omit<Command, "output"> & { readonly output: null })

const publicMessage = ({ kind, id, text }: Message): Message => ({ kind, id, text })

const publicCommand = ({
  kind,
  id,
  command,
  logicalCommand,
  status,
  exitCode,
}: Command): Extract<PublicTurnItem, { kind: "command" }> => ({
  kind,
  id,
  command,
  status,
  exitCode,
  output: null,
  ...(logicalCommand === undefined ? {} : { logicalCommand }),
})

/** Reads only the supplied items, in order, and redacts command output. */
export function* publicTurnItems(turn: SessionTurn): IterableIterator<PublicTurnItem> {
  for (const item of turn.items) {
    if (item.kind === "agent-message") yield publicMessage(item)
    if (item.kind === "command") yield publicCommand(item)
  }
}

export const lastPublicTurnMessage = (turn: SessionTurn) => {
  const found = turn.items.findLast((item) => item.kind === "agent-message")
  return found?.kind === "agent-message" ? publicMessage(found) : undefined
}

export const lastPublicTurnCommand = (turn: SessionTurn, command: string) => {
  const found = turn.items.findLast(
    (item) =>
      item.kind === "command" && (item.command === command || item.logicalCommand === command),
  )
  return found?.kind === "command" ? publicCommand(found) : undefined
}
