import type { ApprovalInfo, ApprovalOutcome, ChatItem } from "@chatgpt-mod/sdk"
import { Option, Schema } from "effect"

import type { ChatScope } from "../chat/conversation.ts"
import type { ServerRequest } from "../profiles.ts"
import { ApprovalParams } from "../traffic/protocol.ts"

export type Answer = Exclude<ApprovalOutcome, "ask">

/** A decoded request and, when plugins may answer it, the result to send for each outcome. */
interface ReadApproval {
  readonly info: ApprovalInfo
  readonly answer?: (outcome: Answer) => unknown
}

interface Lookup {
  readonly scope: ChatScope
  readonly item: (chatId: string, itemId: string) => ChatItem | undefined
}

type Reader = (request: ServerRequest, lookup: Lookup) => ReadApproval | undefined

const decode = <A>(schema: Schema.Decoder<A>, value: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value))

const base = (
  request: ServerRequest,
  params: { readonly threadId: string; readonly turnId: string; readonly reason?: string | null },
  lookup: Lookup,
) => ({
  id: String(request.id),
  chatId: params.threadId,
  turnId: params.turnId,
  reason: params.reason ?? null,
  ...lookup.scope(params.threadId),
})

/** Command and file-change decisions of protocol v2. */
const DECISIONS = {
  allow: "accept",
  "allow-session": "acceptForSession",
  deny: "decline",
  cancel: "cancel",
} as const

/**
 * The decision to send; a request may restrict the decisions it accepts (a sandbox escalation
 * offers accept and cancel only): refusing it then cancels, a session approval approves once.
 */
const decision = (available: ReadonlyArray<string> | null) => (outcome: Answer) => {
  const wanted = DECISIONS[outcome]
  if (available === null || available.includes(wanted)) return { decision: wanted }
  return { decision: outcome === "allow-session" ? "accept" : "cancel" }
}

const names = (decisions: ReadonlyArray<unknown> | null | undefined) =>
  decisions?.filter((entry): entry is string => typeof entry === "string") ?? null

const command: Reader = (request, lookup) => {
  const params = decode(ApprovalParams.command, request.params)
  if (params === undefined) return
  const parsed = (params.commandActions ?? []).map((action) => action.command)
  const commandLine = params.command ?? ""
  const shown = parsed.length > 0 ? parsed.join(" && ") : commandLine
  const cwd = params.cwd ?? null
  return {
    info: {
      ...base(request, params, lookup),
      kind: "command",
      command: shown,
      commandLine,
      cwd,
      summary: shown,
    },
    answer: decision(names(params.availableDecisions)),
  }
}

const fileChange: Reader = (request, lookup) => {
  const params = decode(ApprovalParams.fileChange, request.params)
  if (params === undefined) return
  const item = params.itemId === undefined ? undefined : lookup.item(params.threadId, params.itemId)
  const files = item?.kind === "file-change" ? item.files : []
  const summary = files.length > 0 ? files.join(", ") : (params.reason ?? "file changes")
  const grantRoot = params.grantRoot ?? null
  return {
    info: { ...base(request, params, lookup), kind: "file-change", files, grantRoot, summary },
    answer: decision(null),
  }
}

/** The requested permissions, as sent (null parts dropped), granted on approval. */
const requested = (params: unknown): Readonly<Record<string, unknown>> => {
  const asked: unknown =
    typeof params === "object" && params !== null ? Reflect.get(params, "permissions") : null
  if (typeof asked !== "object" || asked === null) return {}
  return Object.fromEntries(Object.entries(asked).filter(([, value]) => value !== null))
}

const permissions: Reader = (request, lookup) => {
  const params = decode(ApprovalParams.permissions, request.params)
  if (params === undefined) return
  const network = params.permissions.network?.enabled === true
  const read = params.permissions.fileSystem?.read ?? []
  const write = params.permissions.fileSystem?.write ?? []
  const parts = [
    ...(network ? ["network"] : []),
    ...(read.length > 0 ? [`read ${read.join(", ")}`] : []),
    ...(write.length > 0 ? [`write ${write.join(", ")}`] : []),
  ]
  const summary = parts.join("; ")
  const granted = requested(request.params)
  return {
    info: { ...base(request, params, lookup), kind: "permissions", network, read, write, summary },
    answer: (outcome) =>
      outcome === "allow" || outcome === "allow-session"
        ? { permissions: granted, scope: outcome === "allow" ? "turn" : "session" }
        : { permissions: {}, scope: "turn" },
  }
}

const userInput: Reader = (request, lookup) => {
  const params = decode(ApprovalParams.userInput, request.params)
  if (params === undefined) return
  const questions = params.questions.map((question) => question.question)
  const summary = questions.join(" / ")
  return { info: { ...base(request, params, lookup), kind: "user-input", questions, summary } }
}

const READERS: Readonly<Record<string, Reader>> = {
  "item/commandExecution/requestApproval": command,
  "item/fileChange/requestApproval": fileChange,
  "item/permissions/requestApproval": permissions,
  "item/tool/requestUserInput": userInput,
}

/** The approval a server request asks for, or undefined for other requests. */
export const readApproval = (request: ServerRequest, lookup: Lookup) =>
  READERS[request.method]?.(request, lookup)
