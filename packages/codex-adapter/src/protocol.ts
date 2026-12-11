import { AppServerSchemas } from "@chatgpt-mod/sdk"
import { Schema } from "effect"

/**
 * Shapes of the messages between the app page and its main process on Codex 26.1201, and of the
 * app-server protocol v2 notifications the core maps to SDK events (generated reference:
 * docs/research/hooks/app-server-protocol.md). Unknown fields are ignored; unknown messages are
 * passed through untouched.
 */
const RequestId = Schema.Union([Schema.String, Schema.Finite])

const JsonRpcRequest = Schema.Struct({
  id: RequestId,
  method: Schema.String,
  params: Schema.optionalKey(Schema.Unknown),
})

/** Page → main: a JSON-RPC request for the app-server. */
export const OutgoingRequest = Schema.Struct({
  type: Schema.Literal("mcp-request"),
  hostId: Schema.String,
  request: JsonRpcRequest,
})

/** Main → page: notification, response, or request from the server (approvals). */
const IncomingNotification = Schema.Struct({
  type: Schema.Literal("mcp-notification"),
  hostId: Schema.String,
  method: Schema.String,
  params: Schema.optionalKey(Schema.Unknown),
})

const IncomingResponse = Schema.Struct({
  type: Schema.Literal("mcp-response"),
  hostId: Schema.String,
  message: Schema.Struct({
    id: RequestId,
    result: Schema.optionalKey(Schema.Unknown),
    error: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
  }),
})

const IncomingServerRequest = Schema.Struct({
  type: Schema.Literal("mcp-request"),
  hostId: Schema.String,
  request: JsonRpcRequest,
})

export const Incoming = Schema.Union([
  IncomingNotification,
  IncomingResponse,
  IncomingServerRequest,
])
export type Incoming = typeof Incoming.Type

const TurnError = Schema.Struct({ message: Schema.String })

export const Turn = Schema.Struct({
  id: Schema.String,
  status: Schema.Literals(["completed", "interrupted", "failed", "inProgress"]),
  error: Schema.NullOr(TurnError),
  durationMs: Schema.NullOr(Schema.Finite),
})

export const TurnNotification = Schema.Struct({ threadId: Schema.String, turn: Turn })

/** ThreadItem: discriminated by "type"; fields are read loosely by items.ts. */
export const ItemNotification = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  item: Schema.Record(Schema.String, Schema.Unknown),
})

export const DiffNotification = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  diff: Schema.String,
})

export const ThreadStarted = Schema.Struct({ thread: AppServerSchemas.Thread })

/** Flags of a started thread that mark the app's own threads (titles, subagents). */
export const ThreadFlags = Schema.Struct({
  thread: Schema.Struct({
    id: Schema.String,
    ephemeral: Schema.optionalKey(Schema.Boolean),
    parentThreadId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
})

export const ThreadNameUpdated = Schema.Struct({
  threadId: Schema.String,
  threadName: Schema.optionalKey(Schema.String),
})

export const SettingsUpdated = Schema.Struct({
  threadId: Schema.String,
  threadSettings: AppServerSchemas.ThreadSettings,
})

/** thread/start and thread/resume results: the thread and its effective settings. */
export const ThreadOpened = Schema.Struct({
  thread: Schema.Struct({ id: Schema.String }),
  model: Schema.String,
  serviceTier: Schema.NullOr(Schema.String),
  reasoningEffort: Schema.NullOr(Schema.String),
  approvalPolicy: Schema.Unknown,
  sandbox: Schema.Unknown,
})

/** Params of the requests carrying user input (turn/start, turn/steer). */
export const UserInputParams = Schema.Struct({
  threadId: Schema.optionalKey(Schema.String),
  input: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
})

const ApprovalBase = {
  threadId: Schema.String,
  turnId: Schema.String,
  itemId: Schema.optionalKey(Schema.String),
  reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
}

const Paths = Schema.NullOr(Schema.Array(Schema.String))

/** Server requests waiting on the user (protocol v2), by method. */
export const ApprovalParams = {
  command: Schema.Struct({
    ...ApprovalBase,
    command: Schema.optionalKey(Schema.NullOr(Schema.String)),
    cwd: Schema.optionalKey(Schema.NullOr(Schema.String)),
    commandActions: Schema.optionalKey(
      Schema.NullOr(Schema.Array(Schema.Struct({ command: Schema.String }))),
    ),
    availableDecisions: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Unknown))),
  }),
  fileChange: Schema.Struct({
    ...ApprovalBase,
    grantRoot: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
  permissions: Schema.Struct({
    ...ApprovalBase,
    permissions: Schema.Struct({
      network: Schema.NullOr(Schema.Struct({ enabled: Schema.NullOr(Schema.Boolean) })),
      fileSystem: Schema.NullOr(Schema.Struct({ read: Paths, write: Paths })),
    }),
  }),
  userInput: Schema.Struct({
    ...ApprovalBase,
    questions: Schema.Array(Schema.Struct({ question: Schema.String })),
  }),
}
