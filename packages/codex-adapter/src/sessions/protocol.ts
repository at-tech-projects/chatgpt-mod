import {
  AppServerSchemas,
  type ChatItem,
  type SessionAgentItem,
  type SessionMode,
  type SessionThread,
  type SessionTurn,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { toChatItem } from "../chat/items.ts"
import { Turn } from "../traffic/protocol.ts"
import { isDispatch } from "./dispatch.ts"

export const Id = Schema.String.check(Schema.isPattern(/\S/u))
export const Empty = Schema.Record(Schema.String, Schema.Never)
const MaybeId = Schema.NullOr(Id)
const OptionalId = Schema.optionalKey(Id)
const OptionalBoolean = Schema.optionalKey(Schema.Boolean)
const Cursor = Schema.NullOr(Schema.String)
const ModeKind = Schema.Literals(["plan", "default"])
const ItemsView = Schema.Literals(["notLoaded", "summary", "full"])

export const Status = Schema.Union([
  Schema.Struct({ type: Schema.Literals(["idle", "notLoaded", "systemError"]) }),
  Schema.Struct({
    type: Schema.Literal("active"),
    activeFlags: Schema.Array(Schema.Literals(["waitingOnApproval", "waitingOnUserInput"])),
  }),
])

const Activity = Schema.Struct({
  type: Schema.Literal("subAgentActivity"),
  id: Id,
  kind: Schema.Literals(["started", "interacted", "interrupted", "completed"]),
  agentThreadId: Id,
  agentPath: Schema.String,
})

const AgentCall = Schema.Struct({
  type: Schema.Literal("collabAgentToolCall"),
  id: Id,
  tool: Schema.Literals([
    "spawnAgent",
    "sendInput",
    "resumeAgent",
    "wait",
    "closeAgent",
    "sendMessage",
    "followupTask",
    "interruptAgent",
    "listAgents",
  ]),
  status: Schema.Literals(["inProgress", "completed", "failed", "interrupted"]),
  senderThreadId: Id,
  receiverThreadIds: Schema.Array(Id),
  agentsStates: Schema.Record(
    Id,
    Schema.Struct({
      status: Schema.Literals([
        "pendingInit",
        "running",
        "interrupted",
        "completed",
        "errored",
        "shutdown",
        "notFound",
      ]),
      message: Schema.NullOr(Schema.String),
    }),
  ),
})

// Malformed agent items must not fall through to the generic chat item mapper.
const OtherItem = Schema.StructWithRest(
  Schema.Struct({
    id: Id,
    type: Id.check(
      Schema.makeFilter(
        (type) =>
          type !== "subAgentActivity" &&
          type !== "collabAgentToolCall" &&
          !Object.hasOwn(Object.prototype, type),
      ),
    ),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
)
export const Item = Schema.Union([Activity, AgentCall, OtherItem])

export const toItem = (item: typeof Item.Type): ChatItem | SessionAgentItem => {
  if (isDispatch(item)) return { kind: "agent-dispatch", id: item.id }
  if (Schema.is(Activity)(item)) {
    const { id, kind, agentThreadId, agentPath } = item
    return { kind: "agent-activity", id, activity: kind, agentThreadId, agentPath }
  }
  if (Schema.is(AgentCall)(item)) {
    const { id, tool, status, senderThreadId, receiverThreadIds, agentsStates } = item
    return { kind: "agent-call", id, tool, status, senderThreadId, receiverThreadIds, agentsStates }
  }
  return toChatItem(item)
}

export const FullTurn = Schema.Struct({
  ...Turn.fields,
  id: Id,
  clientTurnId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  rootTurnId: MaybeId,
  items: Schema.Array(Item),
  itemsView: ItemsView,
  startedAt: Schema.NullOr(Schema.Finite),
  completedAt: Schema.NullOr(Schema.Finite),
})

export const toTurn = (turn: typeof FullTurn.Type): SessionTurn => ({
  ...turn,
  error: turn.error?.message ?? null,
  items: turn.items.map(toItem),
})

export const Thread = Schema.Struct({
  ...AppServerSchemas.Thread.fields,
  id: Id,
  sessionId: Id,
  parentThreadId: MaybeId,
  forkedFromId: MaybeId,
  attachedToThreadId: Schema.optionalKey(MaybeId),
  agentRole: Schema.NullOr(Schema.String),
  agentNickname: Schema.NullOr(Schema.String),
  canAcceptDirectInput: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
  ephemeral: Schema.Boolean,
  historyMode: Schema.Literals(["legacy", "paginated"]),
  status: Status,
  turns: Schema.Array(FullTurn),
})

export const toThread = (thread: typeof Thread.Type): SessionThread => ({
  ...thread,
  turns: thread.turns.map(toTurn),
})

export const Mode = Schema.Struct({
  mode: ModeKind,
  settings: Schema.Struct({ model: Id, reasoning_effort: MaybeId }),
})

export const toMode = ({ mode, settings }: typeof Mode.Type): SessionMode => ({
  mode,
  model: settings.model,
  effort: settings.reasoning_effort,
})

export const encodeMode = (value: SessionMode | undefined) => {
  if (value === undefined) return {}
  const { mode, model, effort } = value
  const settings = { model, reasoning_effort: effort, developer_instructions: null }
  return { collaborationMode: { mode, settings } }
}

export const Presets = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      name: Id,
      mode: Schema.NullOr(ModeKind),
      model: MaybeId,
      reasoning_effort: MaybeId,
    }),
  ),
})

const Page = { nextCursor: Cursor, backwardsCursor: Cursor }
export const ThreadPage = Schema.Struct({ ...Page, data: Schema.Array(Thread) })
export const TurnPage = Schema.Struct({ ...Page, data: Schema.Array(FullTurn) })
export const History = Schema.Struct({
  thread: Thread,
  turnsBackwardsCursor: Cursor,
  itemsBackwardsCursor: Cursor,
})
export const Resumed = Schema.Struct({
  ...History.fields,
  collaborationMode: Schema.optionalKey(Schema.NullOr(Mode)),
})

const Pagination = {
  limit: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  cursor: Schema.optionalKey(Cursor),
}
export const LoadedQuery = Schema.Struct(Pagination)
export const LoadedPage = Schema.Struct({
  data: Schema.Array(Id),
  nextCursor: Cursor.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
const sortDirection = Schema.optionalKey(Schema.Literals(["asc", "desc"]))
export const Query = Schema.Struct({
  ...Pagination,
  sortDirection,
  cwd: OptionalId,
  archived: OptionalBoolean,
  searchTerm: Schema.optionalKey(Schema.String),
  sortKey: Schema.optionalKey(
    Schema.Literals(["created_at", "updated_at", "recency_at", "section_position"]),
  ),
})
export const Children = Schema.Struct({ ...Query.fields, parentThreadId: Id })
export const Descendants = Schema.Struct({ ...Query.fields, ancestorThreadId: Id })
export const agentQuery = (query: typeof Children.Type | typeof Descendants.Type) => ({
  ...query,
  sourceKinds: [
    "subAgent",
    "subAgentReview",
    "subAgentCompact",
    "subAgentThreadSpawn",
    "subAgentOther",
  ],
})
export const TurnsQuery = Schema.Struct({
  ...Pagination,
  sortDirection,
  threadId: Id,
  itemsView: Schema.optionalKey(ItemsView),
})
export const ModelsQuery = Schema.Struct({
  ...Pagination,
  includeHidden: OptionalBoolean,
  modelProvider: OptionalId,
})

const Options = {
  model: OptionalId,
  serviceTier: Schema.optionalKey(MaybeId),
}
export const Create = Schema.Struct({ ...Options, cwd: OptionalId, ephemeral: OptionalBoolean })
export const Read = Schema.Struct({ threadId: Id, includeTurns: OptionalBoolean })
export const Resume = Schema.Struct({ ...Options, threadId: Id, excludeTurns: OptionalBoolean })
export const Fork = Schema.Struct({
  ...Resume.fields,
  lastTurnId: OptionalId,
  ephemeral: OptionalBoolean,
}).check(
  Schema.makeFilter(({ ephemeral, excludeTurns }) => ephemeral !== true || excludeTurns !== false),
)

const TurnSettings = {
  ...Options,
  effort: OptionalId,
  summary: Schema.optionalKey(Schema.Literals(["auto", "concise", "detailed", "none"])),
}
const ThreadSettings = {
  ...TurnSettings,
  collaborationMode: Schema.optionalKey(
    Schema.Struct({ mode: ModeKind, model: Id, effort: MaybeId }),
  ),
}
export const ThreadPatch = Schema.Struct({ threadId: Id, ...ThreadSettings }).check(
  Schema.isMinProperties(2),
)
export const TurnPatch = Schema.Struct({ threadId: Id, turnId: Id, ...TurnSettings }).check(
  Schema.isMinProperties(3),
)
export const Start = Schema.Struct({
  ...ThreadSettings,
  threadId: Id,
  text: Id,
  serviceTierForTurn: OptionalId,
  clientUserMessageId: OptionalId,
  parentTurnId: OptionalId,
  rootTurnId: OptionalId,
})
export const Steer = Schema.Struct({ threadId: Id, expectedTurnId: Id, text: Id })
