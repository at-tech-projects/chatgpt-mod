import type { ChatItem, ChatScoped, TurnInfo } from "@chatgpt-mod/sdk"
import { Schema } from "effect"

import type { Turn } from "../traffic/protocol.ts"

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

const singleAction = Schema.is(
  Schema.Tuple([
    Schema.Struct({
      type: Schema.Literals(["unknown", "read", "listFiles", "search"]),
      command: Schema.NonEmptyString.check(Schema.isTrimmed()),
    }),
  ]),
)

// The host path can have single or doubled separators. Require the same width throughout.
const pwsh = /^[A-Za-z]:(\\{1,2})(?:[\p{L}\p{N}_.() -]*[\p{L}\p{N}_()-]\1)*pwsh\.exe$/u
const wrapper = /^"([^"]+)" -Command '([^'\p{Cc}\u2028\u2029]+)'$/u
// macOS: the user's shell by absolute path, the exact -lc option and one single-quoted argument.
const posix = /^\/(?:[\w-][\w.-]*\/)*(?:zsh|bash|sh) -lc '([^'\p{Cc}\u2028\u2029]+)'$/u

const typedInput = (raw: string) => {
  const [, host, input] = wrapper.exec(raw) ?? []
  if (host !== undefined) return pwsh.test(host) ? input : undefined
  return posix.exec(raw)?.[1]
}

const logicalInput = (raw: string, actions: unknown) => {
  if (!singleAction(actions)) return {}
  const input = typedInput(raw)
  return input !== undefined && input === actions[0].command ? { logicalCommand: input } : {}
}

const command = (item: Fields, id: string): ChatItem => {
  const exitCode = item["exitCode"]
  const raw = text(item, "command") ?? ""
  return {
    kind: "command",
    id,
    command: raw,
    ...logicalInput(raw, item["commandActions"]),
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

export const toTurnInfo = (
  chatId: string,
  turn: Schema.Schema.Type<typeof Turn>,
  scope: Omit<ChatScoped, "chatId">,
): TurnInfo => ({
  chatId,
  turnId: turn.id,
  status: STATUS[turn.status],
  error: turn.error?.message ?? null,
  durationMs: turn.durationMs,
  ...scope,
})
