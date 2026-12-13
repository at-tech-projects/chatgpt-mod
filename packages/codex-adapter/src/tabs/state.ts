import type { Loadable, Support, TabsView, writable } from "@chatgpt-mod/sdk"

import type { CodexUiStatus } from "../codex-react/index.ts"
import type { BuildProfile } from "../profiles.ts"
import type { PanelRegistry } from "../surfaces/panel-registry.ts"
import { makeTabMemory, pageStorage, type TabMemory } from "./memory.ts"
import { type ChatScope, type Controller, findController, findRegistry } from "./native.ts"
import { makePluginTabType, type PluginTabType } from "./plugin-type.ts"
import type { StripTab } from "./view.ts"

export const SUPPORTED: Support = { _tag: "Supported" }
export const unsupported = (reason: string): Support => ({ _tag: "Unsupported", reason })

export interface Native {
  readonly controller: Controller
  readonly registry: boolean
  readonly type: PluginTabType
}

export interface Ctx {
  readonly doc: Document
  readonly profile: BuildProfile
  readonly codexUi: CodexUiStatus
  readonly panels: PanelRegistry
  readonly memory: TabMemory
  readonly current: ReturnType<typeof writable<Loadable<TabsView>>>
  readonly state: {
    native: Native | undefined
    attempts: number
    lastAttempt: number
    reason: string
    scope: ChatScope | undefined
    unwatch: (() => void) | undefined
    strip: ReadonlyArray<StripTab>
    readonly replacing: Set<string>
  }
}

/** The controller loads with the app's chunks: searched again at most every 2 s. */
const RETRY_MS = 2000
export const LOADING_ATTEMPTS = 5

export const resolveNative = (ctx: Ctx, force = false): Native | undefined => {
  const { state, codexUi } = ctx
  if (state.native !== undefined) return state.native
  if (codexUi._tag === "Unavailable") {
    state.reason = `the app's React was not found: ${codexUi.reason}`
    state.attempts = LOADING_ATTEMPTS
    return undefined
  }
  const now = Date.now()
  if (!force && now - state.lastAttempt < RETRY_MS) return undefined
  state.lastAttempt = now
  state.attempts += 1
  const codex = codexUi.ui.react
  const controller = findController(codex.modules, ctx.profile.tabs)
  if (controller === undefined) {
    state.reason = "the app's tab controller was not found"
    return undefined
  }
  const registry = findRegistry(codex.modules, ctx.profile.tabs)
  const type = makePluginTabType(codex, controller, ctx, registry)
  state.native = { controller, registry: registry !== undefined, type }
  return state.native
}

/** Saved plugin tabs the app showed as placeholders are reopened once their plugin is back. */
export const restorePlaceholders = (ctx: Ctx, native: Native, scope: ChatScope) => {
  for (const tab of ctx.state.strip) {
    const panel = tab.placeholder === undefined ? undefined : ctx.panels.get(tab.placeholder)
    if (panel === undefined || ctx.state.replacing.has(tab.nativeId)) continue
    ctx.state.replacing.add(tab.nativeId)
    queueMicrotask(() => {
      native.type.openIn(scope.raw, panel, false, tab.nativeId)
      ctx.state.replacing.delete(tab.nativeId)
    })
  }
}

/** Reopens the plugin tabs remembered for the chat, and remembers those open now. */
export const remember = (ctx: Ctx, native: Native, scope: ChatScope) => {
  const open = ctx.state.strip.flatMap((tab) => (tab.info.plugin === null ? [] : [tab.info.id]))
  const reopen = ctx.memory.sync(scope.id, open, (key) => ctx.panels.get(key) !== undefined)
  for (const key of reopen) {
    const panel = ctx.panels.get(key)
    if (panel !== undefined) {
      queueMicrotask(() => {
        native.type.openIn(scope.raw, panel, false)
      })
    }
  }
}

const initialState = (): Ctx["state"] => ({
  native: undefined,
  attempts: 0,
  lastAttempt: 0,
  reason: "not searched yet",
  scope: undefined,
  unwatch: undefined,
  strip: [],
  replacing: new Set(),
})

/** State of the tabs service; plugin tabs are remembered in the page's own storage. */
export const makeCtx = (fields: Omit<Ctx, "memory" | "state">): Ctx => ({
  ...fields,
  memory: makeTabMemory(pageStorage(fields.doc)),
  state: initialState(),
})
