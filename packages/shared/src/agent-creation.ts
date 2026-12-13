/** Fields a normalized turn item may carry. Only spawn calls use the optional ones. */
export interface AgentCreationItem {
  readonly kind: string
  readonly tool?: string
  readonly status?: string
  readonly senderThreadId?: string
  readonly receiverThreadIds?: readonly string[]
}

// Commentary and progress are ignored when matching the request to its creation call.
const commentary = new Set(["reasoning", "agent-message", "agent-activity"])

const isParentSpawn = (
  call: AgentCreationItem | undefined,
  parentId: string,
): call is AgentCreationItem =>
  call?.kind === "agent-call" &&
  call.tool === "spawnAgent" &&
  call.status === "completed" &&
  call.senderThreadId === parentId

/**
 * Child created by a turn made only of one accepted request followed by one completed
 * spawn call from the parent, with a single non-empty recipient distinct from the parent.
 * An absent or ambiguous creation proof gives null.
 * Turn status, history completeness and the child's own record stay with the caller.
 */
export const createdChild = <Item extends AgentCreationItem>(
  items: ReadonlyArray<Item>,
  parentId: string,
  isRequest: (item: Item) => boolean,
): string | null => {
  const actions = items.filter(({ kind }) => !commentary.has(kind))
  const [request, call] = actions
  if (actions.length !== 2 || request === undefined || !isRequest(request)) return null
  if (!isParentSpawn(call, parentId)) return null
  const recipients = call.receiverThreadIds
  if (recipients?.length !== 1) return null
  const [childId] = recipients
  return childId !== undefined && childId !== "" && childId !== parentId ? childId : null
}
