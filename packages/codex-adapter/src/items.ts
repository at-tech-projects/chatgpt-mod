import type { ApprovalInfo, ChatItem, TurnInfo } from "@chatgpt-mod/sdk"
import type { Schema } from "effect"

import type { Turn } from "./protocol.ts"

type Fields = Readonly<Record<string, unknown>>

const text = (fields: Fields, key: string) => {
  const value = fields[key]
  return typeof value === "string" ? value : null
}

const records = (value: unknown): ReadonlyArray<Fields> =>
  Array.isArray(value)
    ? value.filter((entry): entry is Fields => typeof entry === "object" && entry !== null)
    : []

/** Text parts of a user input list (turn/start input, userMessage content). */
export const inputText = (input: ReadonlyArray<Fields>) =>
  input
    .filter((part) => part["type"] === "text")
    .map((part) => text(part, "text") ?? "")
    .join("\n")

const command = (item: Fields, id: string): ChatItem => {
  const exitCode = item["exitCode"]
  return {
    kind: "command",
    id,
    command: text(item, "command") ?? "",
    status: text(item, "status") ?? "unknown",
    exitCode: typeof exitCode === "number" ? exitCode : null,
    output: text(item, "aggregatedOutput"),
  }
}

const mappers: Readonly<Record<string, (item: Fields, id: string) => ChatItem>> = {
  userMessage: (item, id) => ({
    kind: "user-message",
    id,
    text: inputText(records(item["content"])),
  }),
  agentMessage: (item, id) => ({ kind: "agent-message", id, text: text(item, "text") ?? "" }),
  reasoning: (item, id) => {
    const summary = item["summary"]
    const parts = Array.isArray(summary) ? summary.filter((s) => typeof s === "string") : []
    return { kind: "reasoning", id, summary: parts.join("\n") }
  },
  commandExecution: command,
  fileChange: (item, id) => ({
    kind: "file-change",
    id,
    status: text(item, "status") ?? "unknown",
    files: records(item["changes"]).map((change) => text(change, "path") ?? ""),
  }),
  mcpToolCall: (item, id) => toolCall(item, id),
  dynamicToolCall: (item, id) => toolCall(item, id),
}

const toolCall = (item: Fields, id: string): ChatItem => ({
  kind: "tool-call",
  id,
  tool: text(item, "tool") ?? "",
  server: text(item, "server") ?? text(item, "namespace"),
  status: text(item, "status") ?? "unknown",
})

/** Maps a protocol ThreadItem to the SDK's ChatItem (unknown types become "other"). */
export const toChatItem = (item: Fields): ChatItem => {
  const id = text(item, "id") ?? ""
  const type = text(item, "type") ?? "unknown"
  return mappers[type]?.(item, id) ?? { kind: "other", id, type }
}

const STATUS = {
  inProgress: "running",
  completed: "completed",
  interrupted: "interrupted",
  failed: "failed",
} as const

export const toTurnInfo = (chatId: string, turn: Schema.Schema.Type<typeof Turn>): TurnInfo => ({
  chatId,
  turnId: turn.id,
  status: STATUS[turn.status],
  error: turn.error?.message ?? null,
  durationMs: turn.durationMs,
})

const APPROVALS: Readonly<Record<string, ApprovalInfo["kind"]>> = {
  "item/commandExecution/requestApproval": "command",
  execCommandApproval: "command",
  "item/fileChange/requestApproval": "file-change",
  applyPatchApproval: "file-change",
  "item/permissions/requestApproval": "permissions",
  "item/tool/requestUserInput": "user-input",
}

/** Kind of a server request that waits for the user, or undefined for other requests. */
export const approvalKind = (method: string) => APPROVALS[method]
