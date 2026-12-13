import {
  AgentSettingsError,
  type AgentSettings,
  type AgentSettingsValue,
  type AgentState,
  AppServerSchemas,
  type ConversationState,
  type ModelInfo,
  type Writable,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import type { Traffic } from "../traffic/channel.ts"
import { SettingsUpdated, ThreadOpened } from "../traffic/protocol.ts"

/** Requests whose result carries the full settings of a chat. */
const OPENING = new Set(["thread/start", "thread/resume", "thread/fork"])

const decode = <A>(schema: Schema.Decoder<A>, value: unknown) =>
  Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value))

/** "on-request", "never"… or "granular" for a rule set. */
const approvalName = (policy: unknown) =>
  typeof policy === "string" ? policy : policy === null ? null : "granular"

/** Sandbox policies are tagged objects ({ type: "workspaceWrite", … }). */
const sandboxName = (policy: unknown) => {
  if (typeof policy === "string") return policy
  const type: unknown =
    typeof policy === "object" && policy !== null ? Reflect.get(policy, "type") : null
  return typeof type === "string" ? type : null
}

type Model = typeof AppServerSchemas.Model.Type

const toModel = (model: Model): ModelInfo => ({
  id: model.model,
  name: model.displayName,
  efforts: model.supportedReasoningEfforts.map((effort) => effort.reasoningEffort),
  defaultEffort: model.defaultReasoningEffort,
  speeds: model.serviceTiers.map((tier) => tier.id),
})

const fromOpened = (opened: typeof ThreadOpened.Type): AgentSettingsValue => ({
  model: opened.model,
  effort: opened.reasoningEffort,
  speed: opened.serviceTier,
  approval: approvalName(opened.approvalPolicy),
  sandbox: sandboxName(opened.sandbox),
})

const fromSettings = (
  settings: typeof SettingsUpdated.Type.threadSettings,
): AgentSettingsValue => ({
  model: settings.model,
  effort: settings.effort,
  speed: settings.serviceTier,
  approval: approvalName(settings.approvalPolicy),
  sandbox: sandboxName(settings.sandboxPolicy),
})

/** Settings by chat; chats opened before the core started are read once with thread/read. */
const makeStore = (traffic: Traffic, conversation: ConversationState["Service"]) =>
  Effect.gen(function* () {
    const byChat = new Map<string, AgentSettingsValue>()
    const current = writable<AgentState>({ chatId: null, settings: null })
    const asked = new Set<string>()
    const context = yield* Effect.context()
    const store = (chatId: string, value: AgentSettingsValue) => {
      byChat.set(chatId, value)
      publish()
    }
    const read = (chatId: string) =>
      traffic.request("thread/read", { threadId: chatId }).pipe(
        Effect.flatMap(
          Schema.decodeUnknownEffect(Schema.Struct({ thread: AppServerSchemas.Thread })),
        ),
        Effect.tap(({ thread }) =>
          Effect.sync(() => {
            if (byChat.has(chatId)) return
            store(chatId, {
              model: thread.model,
              effort: thread.reasoningEffort,
              speed: null,
              approval: null,
              sandbox: null,
            })
          }),
        ),
        Effect.catch((error) =>
          Effect.logWarning(`[chatgpt-mod] thread/read failed: ${error.message}`),
        ),
      )
    const publish = () => {
      const chatId = conversation.current.get().chatId
      if (chatId !== null && !byChat.has(chatId) && !asked.has(chatId)) {
        asked.add(chatId)
        Effect.runForkWith(context)(read(chatId))
      }
      const settings = chatId === null ? null : (byChat.get(chatId) ?? null)
      const before = current.get()
      if (before.chatId !== chatId || before.settings !== settings)
        current.set({ chatId, settings })
    }
    return { current, store, publish }
  })

const loadModels = (traffic: Traffic, models: Writable<ReadonlyArray<ModelInfo>>) =>
  traffic.request("model/list", { includeHidden: false }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(AppServerSchemas.page(AppServerSchemas.Model))),
    Effect.tap((page) =>
      Effect.sync(() => {
        models.set(page.data.filter((model) => !model.hidden).map(toModel))
      }),
    ),
    Effect.catch((error) => Effect.logWarning(`[chatgpt-mod] model/list failed: ${error.message}`)),
  )

const makeUpdate =
  (
    traffic: Traffic,
    conversation: ConversationState["Service"],
  ): AgentSettings["Service"]["update"] =>
  (patch) =>
    Effect.gen(function* () {
      const chatId = conversation.current.get().chatId
      if (chatId === null) return yield* new AgentSettingsError({ message: "no chat on screen" })
      yield* traffic
        .request("thread/settings/update", {
          threadId: chatId,
          ...(patch.model === undefined ? {} : { model: patch.model }),
          ...(patch.effort === undefined ? {} : { effort: patch.effort }),
          ...(patch.speed === undefined ? {} : { serviceTier: patch.speed }),
        })
        .pipe(Effect.mapError((error) => new AgentSettingsError({ message: error.message })))
    })

/**
 * Agent settings of the chat on screen, learnt from the app's own thread/start and thread/resume
 * results and from thread/settings/updated; changed with thread/settings/update.
 */
export const makeAgentSettings = (traffic: Traffic, conversation: ConversationState["Service"]) =>
  Effect.gen(function* () {
    const { current, store, publish } = yield* makeStore(traffic, conversation)
    const models = writable<ReadonlyArray<ModelInfo>>([])
    yield* traffic.results((method, result) => {
      const opened = OPENING.has(method) ? decode(ThreadOpened, result) : undefined
      if (opened !== undefined) store(opened.thread.id, fromOpened(opened))
    })
    yield* traffic.notifications((method, params) => {
      const update =
        method === "thread/settings/updated" ? decode(SettingsUpdated, params) : undefined
      if (update !== undefined) store(update.threadId, fromSettings(update.threadSettings))
    })
    yield* Effect.acquireRelease(
      Effect.sync(() => conversation.current.subscribe(publish)),
      (unsubscribe) =>
        Effect.sync(() => {
          unsubscribe()
        }),
    )
    publish()
    yield* Effect.forkScoped(loadModels(traffic, models))
    return {
      current,
      models,
      update: makeUpdate(traffic, conversation),
    } satisfies AgentSettings["Service"]
  })
