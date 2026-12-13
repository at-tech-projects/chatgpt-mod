import type { PromptCall } from "../../profiles.ts"

/** Prompt-carrying RPC calls of Codex 26.1201 (main-process turn coordinator). */

type Fields = Readonly<Record<string, unknown>>

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const record = (value: unknown) => (isFields(value) ? value : undefined)

const text = (value: unknown) => (typeof value === "string" ? value : undefined)

/**
 * sendMessage({ conversationId, message: { text, context: { prompt } } }, …): a follow-up in an
 * existing chat. The turn input is built from context.prompt; text is what the chat restores.
 */
const sendMessage: PromptCall = {
  method: "sendMessage",
  read: ([first]) => {
    const params = record(first)
    const message = record(params?.["message"])
    const typed = text(record(message?.["context"])?.["prompt"]) ?? text(message?.["text"])
    return typed === undefined
      ? undefined
      : { text: typed, chatId: text(params?.["conversationId"]) ?? null, attachments: 0 }
  },
  write: ([first, ...others], replacement) => {
    const params = record(first) ?? {}
    const message = record(params["message"]) ?? {}
    const context = record(message["context"])
    const rewritten = {
      ...message,
      text: replacement,
      ...(context === undefined ? {} : { context: { ...context, prompt: replacement } }),
    }
    return [{ ...params, message: rewritten }, ...others]
  },
}

const parts = (params: Fields | undefined): ReadonlyArray<Fields | undefined> => {
  const input: unknown = params?.["input"]
  return Array.isArray(input) ? input.map(record) : []
}

/** startConversation({ input: UserInput[], … }, …): the first prompt of a new chat. */
const startConversation: PromptCall = {
  method: "startConversation",
  read: ([first]) => {
    const input = parts(record(first))
    if (input.length === 0) return
    const typed = input
      .filter((part) => part?.["type"] === "text")
      .map((part) => text(part?.["text"]) ?? "")
    return { text: typed.join("\n"), chatId: null, attachments: input.length - typed.length }
  },
  write: ([first, ...others], replacement) => {
    const params = record(first) ?? {}
    const rest = parts(params).filter((part) => part?.["type"] !== "text")
    // Rich spans (mentions) index the old text: they are dropped with it.
    return [
      { ...params, input: [{ type: "text", text: replacement, text_elements: [] }, ...rest] },
      ...others,
    ]
  },
}

export const PROMPT_CALLS_26_1201: ReadonlyArray<PromptCall> = [sendMessage, startConversation]
