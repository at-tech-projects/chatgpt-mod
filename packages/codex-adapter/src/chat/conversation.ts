import {
  type Chat,
  type ChatItem,
  type ChatScoped,
  Conversation,
  type ConversationSnapshot,
  type Events,
  type EventType,
  type Loadable,
  type Readable,
  type TurnInfo,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import type { DomWatcher } from "../page/dom.ts"
import type { BuildProfile } from "../profiles.ts"
import type { Traffic } from "../traffic/channel.ts"
import {
  DiffNotification,
  ItemNotification,
  ThreadFlags,
  ThreadNameUpdated,
  ThreadStarted,
  TurnNotification,
  UserInputParams,
} from "../traffic/protocol.ts"
import type { RpcCalls } from "../traffic/rpc-port.ts"
import { inputText, toChatItem, toTurnInfo } from "./items.ts"
import { makeOrigins, type Origins } from "./origin.ts"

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
type Handler = (method: string, params: unknown) => void
/** Origin and window scope of an event about a chat (null = new chat from this window). */
export type ChatScope = (chatId: string | null) => Omit<ChatScoped, "chatId">

interface Mapping {
  readonly emit: Emit
  readonly remember: (chatId: string, change: (chat: ChatMemory) => ChatMemory) => void
  readonly scope: ChatScope
  readonly origins: Origins
}

const onTurn =
  ({ emit, remember, scope }: Mapping): Handler =>
  (method, params) => {
    const turn = decode(TurnNotification, params)
    if (turn === undefined) return
    const info = toTurnInfo(turn.threadId, turn.turn, scope(turn.threadId))
    const started = method === "turn/started"
    remember(turn.threadId, (chat) => ({
      running: info.status === "running",
      lastTurn: info,
      items: started ? [] : chat.items,
    }))
    emit(started ? Conversation.TurnStarted : Conversation.TurnCompleted, info)
  }

const onItem =
  ({ emit, remember, scope }: Mapping): Handler =>
  (method, params) => {
    const update = decode(ItemNotification, params)
    if (update === undefined) return
    const item = toChatItem(update.item)
    remember(update.threadId, (chat) => ({ ...chat, items: upsert(chat.items, item) }))
    const event = method === "item/started" ? Conversation.ItemStarted : Conversation.ItemCompleted
    emit(event, { chatId: update.threadId, turnId: update.turnId, item, ...scope(update.threadId) })
  }

const onThreadStarted =
  ({ emit, scope, origins }: Mapping): Handler =>
  (_method, params) => {
    const flags = decode(ThreadFlags, params)?.thread
    if (flags !== undefined) origins.started(flags)
    const thread = decode(ThreadStarted, params)?.thread
    if (thread === undefined) return
    emit(Conversation.ChatStarted, {
      chatId: thread.id,
      title: thread.name,
      projectId: thread.projectId ?? null,
      ...scope(thread.id),
    })
  }

/** App-server notification → SDK event (and chat memory). */
const notificationHandlers = (mapping: Mapping): Readonly<Record<string, Handler>> => {
  const { emit, scope } = mapping
  const turn = onTurn(mapping)
  const item = onItem(mapping)
  return {
    "turn/started": turn,
    "turn/completed": turn,
    "item/started": item,
    "item/completed": item,
    "turn/diff/updated": (_method, params) => {
      const diff = decode(DiffNotification, params)
      if (diff === undefined) return
      const { threadId, turnId } = diff
      emit(Conversation.DiffUpdated, {
        chatId: threadId,
        turnId,
        diff: diff.diff,
        ...scope(threadId),
      })
    },
    "thread/started": onThreadStarted(mapping),
    "thread/name/updated": (_method, params) => {
      const renamed = decode(ThreadNameUpdated, params)
      if (renamed === undefined) return
      const chatId = renamed.threadId
      const title = renamed.threadName ?? null
      emit(Conversation.ChatRenamed, { chatId, title, projectId: null, ...scope(chatId) })
    },
  }
}

const prompted =
  ({ emit, scope, origins }: Mapping) =>
  (prompt: {
    readonly chatId: string | null
    readonly text: string
    readonly attachments: number
  }) => {
    origins.prompted(prompt.chatId)
    emit(Conversation.PromptSubmitted, { ...prompt, ...scope(prompt.chatId) })
  }

/** The chat on screen (from the page) with what this session saw of it. */
const makeState = (
  doc: Document,
  profile: BuildProfile,
  changed: (chatId: string | null, previous: string | null) => void,
) => {
  const memory = new Map<string, ChatMemory>()
  const current = writable<ConversationSnapshot>({ chatId: null, ...EMPTY })
  // A freshly opened empty chat may have neither a sidebar row nor a first message.
  // Keep the confirmed route only while the same router and native tab scope agree.
  let route: (() => string | null) | undefined
  const activeChat = () => {
    const visible = profile.activeChat(doc)
    const chatId = visible ?? route?.() ?? null
    if (visible !== null || chatId === null) route = undefined
    return chatId
  }
  const publish = () => {
    const chatId = activeChat()
    const next = { chatId, ...(chatId === null ? EMPTY : (memory.get(chatId) ?? EMPTY)) }
    const before = current.get()
    const same =
      before.chatId === next.chatId &&
      before.running === next.running &&
      before.lastTurn === next.lastTurn &&
      before.items === next.items
    if (same) return
    current.set(next)
    if (before.chatId !== chatId) changed(chatId, before.chatId)
  }
  const remember: Mapping["remember"] = (chatId, change) => {
    memory.set(chatId, change(memory.get(chatId) ?? EMPTY))
    publish()
  }
  const item = (chatId: string, itemId: string) =>
    memory.get(chatId)?.items.find((entry) => entry.id === itemId)
  const confirmRoute = (read: () => string | null) => {
    route = read
    publish()
  }
  return { current, publish, remember, item, activeChat, confirmRoute }
}

const listedIn = (chats: Readable<Loadable<ReadonlyArray<Chat>>>) => (chatId: string) => {
  const loaded = chats.get()
  return loaded.status === "ready" && loaded.value.some((chat) => chat.id === chatId)
}

/**
 * Maps app-server traffic and the prompt RPC calls to the SDK conversation events, stamped with
 * their origin and window scope, and keeps the state of the chat on screen.
 */
export const makeConversation = (services: {
  readonly doc: Document
  readonly profile: BuildProfile
  readonly traffic: Traffic
  readonly rpc: RpcCalls
  readonly events: Events["Service"]
  readonly watcher: DomWatcher
  readonly chats: Readable<Loadable<ReadonlyArray<Chat>>>
}) =>
  Effect.gen(function* () {
    const { doc, profile, traffic, rpc, events, watcher } = services
    const context = yield* Effect.context()
    const emit: Emit = (event, payload) => {
      Effect.runSyncWith(context)(events.emit(event, payload))
    }
    const origins = makeOrigins(doc, profile, listedIn(services.chats))
    const state = makeState(doc, profile, (chatId, previous) => {
      origins.shown(chatId)
      emit(Conversation.ActiveChanged, { chatId, previous })
    })
    const scope: ChatScope = (chatId) => {
      state.publish()
      return origins.scope(chatId, state.current.get().chatId)
    }
    const mapping: Mapping = { emit, remember: state.remember, scope, origins }
    const handlers = notificationHandlers(mapping)
    const prompt = prompted(mapping)
    yield* traffic.notifications((method, params) => handlers[method]?.(method, params))
    yield* traffic.sent((method, params) => {
      const sent = PROMPT_REQUESTS.has(method) ? decode(UserInputParams, params) : undefined
      if (sent === undefined) return
      const attachments = sent.input.filter((part) => part["type"] !== "text").length
      prompt({ chatId: sent.threadId ?? null, text: inputText(sent.input), attachments })
    })
    yield* rpc.listen((method, args) => {
      const read = profile.rpc.prompts.find((call) => call.method === method)?.read(args)
      if (read !== undefined) prompt(read)
    })
    yield* watcher.subscribe(state.publish)
    state.publish()
    return {
      current: state.current,
      scope,
      item: state.item,
      emit,
      activeChat: state.activeChat,
      confirmRoute: state.confirmRoute,
    }
  })

export type ConversationCore = Effect.Success<ReturnType<typeof makeConversation>>
