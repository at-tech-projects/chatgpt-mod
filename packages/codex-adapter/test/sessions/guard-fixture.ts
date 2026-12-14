import {
  type AppServer,
  AppServerError,
  type GuardedSessionOptions,
  type Worktrees,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { type LocalGuard, localGuards } from "../../src/sessions/guard-config.ts"
import { makeSessions } from "../../src/sessions/host.ts"
import { child, thread } from "./threads.ts"

export const userModel = "gpt-6.3-astra"
export const source = { ...thread, id: "origin", sessionId: "origin", model: userModel }
// The built-in provider without openai_base_url: the request starts with the tool output.
export const parent = { ...thread, sessionId: thread.id, model: userModel, modelProvider: "openai" }
export const v2 = { model: userModel, hidden: false, multiAgentVersion: "v2" }
export const v1 = { id: "picker-id", model: "coordinator", hidden: false, multiAgentVersion: "v1" }
export const turn = {
  id: "T",
  rootTurnId: null,
  status: "inProgress",
  itemsView: "full",
  error: null,
  startedAt: 1,
  completedAt: null,
  durationMs: null,
  items: [],
}
export const tree = "C:\\Home\\.codex\\worktrees\\" + "a".repeat(32) + "\\project"
export const macTree = "/Users/me/.codex/worktrees/" + "a".repeat(32) + "/project"
export const agent = { ...child, cwd: tree, status: thread.status, canAcceptDirectInput: true }
const selection = Schema.decodeUnknownSync(Schema.Struct({ threadId: Schema.String }))
const settings = Schema.decodeUnknownSync(Schema.Struct({ model: Schema.String }))
const page = Schema.decodeUnknownSync(Schema.Struct({ cursor: Schema.optionalKey(Schema.String) }))
const hookFlags = Schema.decodeUnknownSync(
  Schema.Struct({
    config: Schema.Struct({
      hooks: Schema.Struct({
        PreToolUse: Schema.Tuple([
          Schema.Struct({ hooks: Schema.Tuple([Schema.Struct({ command: Schema.String })]) }),
        ]),
        state: Schema.Record(Schema.String, Schema.Struct({ trusted_hash: Schema.String })),
      }),
    }),
  }),
)

export const fixture = (
  sourceCwd = source.cwd,
  guard: LocalGuard = localGuards.windows,
  receipts?: ReadonlyMap<
    string,
    {
      readonly options?: GuardedSessionOptions
      readonly coordination?: string
      readonly channel?: "instructions"
    }
  >,
) => {
  const sends: string[] = []
  const calls: [string, unknown][] = []
  const state = {
    onRequest: undefined as ((method: string) => void) | undefined,
    hook: {} as Record<string, unknown>,
    cwd: guard.platform === "macos" ? macTree : tree,
    allowed: true,
    copies: 1,
    parent: { ...parent },
    agent: { ...agent },
    cold: false,
    catalog: new Map<string, unknown>([["", { data: [v2, v1], nextCursor: null }]]),
    titleReply: {} as unknown,
    turnReply: { turn } as unknown,
    /** Replies to the next turn/start calls, before turnReply. */
    replies: [] as unknown[],
    /** History of a started turn by id. A missing entry reads as completed. */
    history: new Map<string, unknown>(),
    lastTurn: "",
    unsubscribeReply: { status: "unsubscribed" } as unknown,
    concurrentModel: undefined as string | undefined,
    /** Effective configuration returned by config/read, or undefined for a failed request. */
    config: { openai_base_url: null } as Record<string, unknown> | undefined,
    /** Number of the next thread/turns/list requests that fail, like a history not saved yet. */
    unsavedHistory: 0,
  }
  const sent = (method: string) => calls.filter(([name]) => name === method).map(([, p]) => p)
  const selectedThread = (params: unknown) => {
    const { threadId } = selection(params)
    const current = state.cold ? { ...state.parent, status: { type: "notLoaded" } } : state.parent
    const selected = [{ ...source, cwd: sourceCwd }, current, state.agent].find(
      (item) => item.id === threadId,
    )
    if (!selected) throw new Error("Unknown thread")
    return selected
  }
  const start = (params: unknown) => {
    const { threadId } = selection(params)
    if (threadId === parent.id) state.parent.model = state.concurrentModel ?? settings(params).model
    sends.push(threadId)
    const reply = state.replies.shift() ?? state.turnReply
    const started = Schema.decodeUnknownOption(
      Schema.Struct({ turn: Schema.Struct({ id: Schema.String }) }),
    )(reply)
    if (started._tag === "Some") state.lastTurn = started.value.turn.id
    return reply
  }
  const latest = () => ({
    data: [
      state.history.get(state.lastTurn) ?? { ...turn, id: state.lastTurn, status: "completed" },
    ],
    nextCursor: null,
    backwardsCursor: null,
  })
  const host: Worktrees["Service"] = {
    execute: () =>
      Effect.succeed(
        state.allowed
          ? { _tag: "Ready", cwd: state.cwd, branch: "test", head: "abc1234" }
          : { _tag: "Error", code: "PermissionDenied" },
      ),
  }
  const open = (params: unknown) => {
    state.cold = false
    const {
      config: { hooks },
    } = hookFlags(params)
    const [key] = Object.keys(hooks.state)
    if (key === undefined) throw new Error("Missing session-local policy")
    state.hook = {
      key,
      eventName: "preToolUse",
      source: "sessionFlags",
      handlerType: "command",
      async: false,
      enabled: true,
      matcher: ".*",
      trustStatus: "trusted",
      pluginId: null,
      environmentId: null,
      currentHash: hooks.state[key]?.trusted_hash,
      command: hooks.PreToolUse[0].hooks[0].command,
    }
    return {
      thread: state.parent,
      approvalPolicy: "never",
      sandbox: { type: "readOnly", networkAccess: false },
    }
  }
  const replies: Record<string, (params: unknown) => unknown> = {
    "model/list": (params) => state.catalog.get(page(params).cursor ?? ""),
    "thread/name/set": () => state.titleReply,
    "turn/start": start,
    "thread/unsubscribe": () => state.unsubscribeReply,
    "thread/turns/list": latest,
    "thread/revert": () => ({}),
    "config/read": () => ({ config: state.config, origins: {} }),
  }
  const server: AppServer["Service"] = {
    request: (method, params) =>
      Effect.suspend(() =>
        (method === "config/read" && state.config === undefined) ||
        (method === "thread/turns/list" && state.unsavedHistory-- > 0)
          ? Effect.fail(new AppServerError({ method, message: "Unavailable" }))
          : Effect.sync(() => {
              calls.push([method, params])
              state.onRequest?.(method)
              const simple = replies[method]
              if (simple) return simple(params)
              if (method === "thread/settings/update") {
                state.parent.model = settings(params).model
                return {}
              }
              if (method === "thread/start" || method === "thread/resume") return open(params)
              const selected = selectedThread(params)
              if (method === "thread/read") return { thread: selected }
              if (method === "hooks/list")
                return {
                  data: [
                    {
                      cwd: selected.cwd,
                      errors: [],
                      warnings: [],
                      hooks: Array.from({ length: state.copies }, () => state.hook),
                    },
                  ],
                }
              sends.push(method)
              throw new Error("Unexpected request " + method)
            }),
      ),
    notifications: () => Effect.void,
    interceptRequests: () => Effect.die("Unexpected interceptor"),
  }
  return {
    service: makeSessions(server, undefined, {
      worktrees: host,
      guard,
      ...(receipts && { saved: (id: string) => Effect.succeed(receipts.get(id)) }),
    }),
    state,
    sends,
    sent,
  }
}
