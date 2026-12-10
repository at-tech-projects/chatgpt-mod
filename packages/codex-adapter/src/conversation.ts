import {
  type ChatItem,
  Conversation,
  type ConversationSnapshot,
  type ConversationState,
  type Events,
  type EventType,
  type TurnInfo,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import type { DomWatcher } from "./dom.ts"
import { approvalKind, inputText, toChatItem, toTurnInfo } from "./items.ts"
import type { BuildProfile } from "./profiles.ts"
import {
  ApprovalParams,
  DiffNotification,
  ItemNotification,
  ThreadNameUpdated,
  ThreadStarted,
  TurnNotification,
  UserInputParams,
} from "./protocol.ts"
import type { RpcCalls } from "./rpc-port.ts"
import type { Traffic } from "./traffic.ts"

interface ChatMemory {
  readonly running: boolean
  readonly lastTurn: TurnInfo | null
  readonly items: ReadonlyArray<ChatItem>
}

const EMPTY: ChatMemory = { running: false, lastTurn: null, items: [] }
/** Requests carrying user input when the page sends them as app-server requests. */
const PROMPT_REQUESTS = new Set(["turn/start", "turn/steer"])

const decode = <A>(schema: Schema.Decoder<A>, value: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value))

const upsert = (items: ReadonlyArray<ChatItem>, item: ChatItem) =>
  items.some((entry) => entry.id === item.id)
    ? items.map((entry) => (entry.id === item.id ? item : entry))
    : [...items, item]

type Emit = <A>(event: EventType<A>, payload: A) => void
type Remember = (chatId: string, change: (chat: ChatMemory) => ChatMemory) => void
type Handler = (method: string, params: unknown) => void

const turnHandler =
  (emit: Emit, remember: Remember): Handler =>
  (method, params) => {
    const turn = decode(TurnNotification, params)
    if (turn === undefined) return
    const info = toTurnInfo(turn.threadId, turn.turn)
    const started = method === "turn/started"
    remember(turn.threadId, (chat) => ({
      running: info.status === "running",
      lastTurn: info,
      items: started ? [] : chat.items,
    }))
    emit(started ? Conversation.TurnStarted : Conversation.TurnCompleted, info)
  }

const itemHandler =
  (emit: Emit, remember: Remember): Handler =>
  (method, params) => {
    const update = decode(ItemNotification, params)
    if (update === undefined) return
    const item = toChatItem(update.item)
    remember(update.threadId, (chat) => ({ ...chat, items: upsert(chat.items, item) }))
    const event = method === "item/started" ? Conversation.ItemStarted : Conversation.ItemCompleted
    emit(event, { chatId: update.threadId, turnId: update.turnId, item })
  }

/** App-server notification → SDK event (and chat memory). */
const notificationHandlers = (
  emit: Emit,
  remember: Remember,
): Readonly<Record<string, Handler>> => {
  const onTurn = turnHandler(emit, remember)
  const onItem = itemHandler(emit, remember)
  return {
    "turn/started": onTurn,
    "turn/completed": onTurn,
    "item/started": onItem,
    "item/completed": onItem,
    "turn/diff/updated": (_method, params) => {
      const diff = decode(DiffNotification, params)
      if (diff !== undefined) {
        emit(Conversation.DiffUpdated, {
          chatId: diff.threadId,
          turnId: diff.turnId,
          diff: diff.diff,
        })
      }
    },
    "thread/started": (_method, params) => {
      const thread = decode(ThreadStarted, params)?.thread
      if (thread === undefined) return
      emit(Conversation.ChatStarted, {
        chatId: thread.id,
        title: thread.name,
        projectId: thread.projectId ?? null,
      })
    },
    "thread/name/updated": (_method, params) => {
      const renamed = decode(ThreadNameUpdated, params)
      if (renamed === undefined) return
      emit(Conversation.ChatRenamed, {
        chatId: renamed.threadId,
        title: renamed.threadName ?? null,
        projectId: null,
      })
    },
  }
}

const onServerRequest =
  (emit: Emit): Handler =>
  (method, params) => {
    const kind = approvalKind(method)
    const request = kind === undefined ? undefined : decode(ApprovalParams, params)
    if (kind === undefined || request === undefined) return
    const summary = request.command ?? request.reason ?? ""
    emit(Conversation.ApprovalRequested, {
      chatId: request.threadId,
      turnId: request.turnId,
      kind,
      summary,
    })
  }

const onSentRequest =
  (emit: Emit): Handler =>
  (method, params) => {
    const prompt = PROMPT_REQUESTS.has(method) ? decode(UserInputParams, params) : undefined
    if (prompt === undefined) return
    emit(Conversation.PromptSubmitted, {
      chatId: prompt.threadId ?? null,
      text: inputText(prompt.input),
      attachments: prompt.input.filter((part) => part["type"] !== "text").length,
    })
  }

/** The chat on screen (from the page) with what this session saw of it. */
const makeState = (doc: Document, profile: BuildProfile) => {
  const memory = new Map<string, ChatMemory>()
  const current = writable<ConversationSnapshot>({ chatId: null, ...EMPTY })
  const publish = () => {
    const chatId = profile.activeChat(doc)
    const next = { chatId, ...(chatId === null ? EMPTY : (memory.get(chatId) ?? EMPTY)) }
    const before = current.get()
    const same =
      before.chatId === next.chatId &&
      before.running === next.running &&
      before.lastTurn === next.lastTurn &&
      before.items === next.items
    if (!same) current.set(next)
  }
  const remember: Remember = (chatId, change) => {
    memory.set(chatId, change(memory.get(chatId) ?? EMPTY))
    publish()
  }
  return { current, publish, remember }
}

/**
 * Maps app-server traffic and the prompt RPC calls to the SDK conversation events, and keeps
 * the state of the chat on screen.
 */
export const makeConversation = (
  doc: Document,
  profile: BuildProfile,
  traffic: Traffic,
  rpc: RpcCalls,
  events: Events["Service"],
  watcher: DomWatcher,
) =>
  Effect.gen(function* () {
    const { current, publish, remember } = makeState(doc, profile)
    const context = yield* Effect.context()
    const emit: Emit = (event, payload) => {
      Effect.runSyncWith(context)(events.emit(event, payload))
    }
    const handlers = notificationHandlers(emit, remember)
    yield* traffic.notifications((method, params) => handlers[method]?.(method, params))
    yield* traffic.serverRequests(onServerRequest(emit))
    yield* traffic.sent(onSentRequest(emit))
    yield* rpc.listen((method, args) => {
      const prompt = profile.rpc.prompts.find((call) => call.method === method)?.read(args)
      if (prompt !== undefined) emit(Conversation.PromptSubmitted, prompt)
    })
    yield* watcher.subscribe(publish)
    publish()
    return { current } satisfies ConversationState["Service"]
  })
