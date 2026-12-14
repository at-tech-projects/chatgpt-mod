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

// The creation call follows the request item, or stands alone when the caller knows the request.
const creationCall = <Item extends AgentCreationItem>(
  actions: ReadonlyArray<Item>,
  isRequest: (item: Item) => boolean,
  implicitRequest: boolean,
) => {
  const [first, second] = actions
  if (first !== undefined && isRequest(first)) return actions.length === 2 ? second : undefined
  return implicitRequest && actions.length === 1 ? first : undefined
}

/**
 * Child created by a turn made only of one accepted request followed by one completed
 * spawn call from the parent, with a single non-empty recipient distinct from the parent.
 * With implicitRequest, the caller already knows the turn is the request, which its own
 * instructions carried: the spawn call may then be the only action.
 * An absent or ambiguous creation proof gives null.
 * Turn status, history completeness and the child's own record stay with the caller.
 */
export const createdChild = <Item extends AgentCreationItem>(
  items: ReadonlyArray<Item>,
  parentId: string,
  isRequest: (item: Item) => boolean,
  implicitRequest = false,
): string | null => {
  const actions = items.filter(({ kind }) => !commentary.has(kind))
  const call = creationCall(actions, isRequest, implicitRequest)
  if (!isParentSpawn(call, parentId)) return null
  const recipients = call.receiverThreadIds
  if (recipients?.length !== 1) return null
  const [childId] = recipients
  return childId !== undefined && childId !== "" && childId !== parentId ? childId : null
}
