import {
  definePlugin,
  makeHost,
  type Plugin,
  type PluginStatus,
  provide,
} from "@chatgpt-mod/runtime"
import { Effect, Exit, Schema, Scope } from "effect"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"

import {
  AgentSettings,
  type AnchorProps,
  AppServer,
  Approvals,
  AppWindow,
  ChatNavigation,
  Composer,
  ContextMenu,
  ConversationState,
  Events,
  type EventType,
  makeEventBus,
  Notifications,
  Panels,
  type RegisteredPanel,
  Settings,
  Shortcuts,
  Sidebar,
  type SidebarFilter,
  type SidebarTree,
  Slots,
  type TabInfo,
  Tabs,
  visibility,
  Workspace,
} from "../index.ts"
import { chatControls, fakeChatNavigation, testApprovals } from "./chat-controls.ts"
import { fakeTabs } from "./fake-tabs.tsx"
import {
  elementPanels,
  fakeAgentSettings,
  fakeAppServer,
  fakeComposer,
  fakeNotifications,
  fakeWorkspace,
} from "./fakes.tsx"
import { fakeAppWindow, fakeContextMenu, fakeShortcuts } from "./native-fakes.ts"
import { fakeSessions, type TestSessionOptions } from "./session-services.ts"

interface TestCoreOptions extends TestSessionOptions {
  /** Sidebar content seen by filters. */
  readonly sidebar?: ReadonlyArray<SidebarTree>
  /** Anchor ids or services ("tabs", "chatNavigation", "agent") to report as unsupported. */
  readonly unsupported?: ReadonlyArray<string>
  /** Props of each instance of anchors that have props (project rows, messages…). */
  readonly instances?: Readonly<Record<string, ReadonlyArray<AnchorProps>>>
  /** App-server results by method, for AppServer.request / callAppServer. */
  readonly appServer?: Readonly<Record<string, (params: unknown) => unknown>>
  /** Longest wait for approval handlers in milliseconds (default 3000, as in the core). */
  readonly approvalTimeout?: number
  /** The app's own tabs open in the chat on screen (changes, browser…). */
  readonly appTabs?: ReadonlyArray<TabInfo>
  /** False: context menus, window controls and shortcuts answer Unsupported (no preload). */
  readonly native?: boolean
}

const memorySettings = (stored: Map<string, string>): Settings["Service"] => {
  const listeners = new Set<() => void>()
  return {
    read: (plugin, key) => stored.get(`${plugin}/${key}`),
    write: (plugin, key, json) => {
      stored.set(`${plugin}/${key}`, json)
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const elementSlots = (root: HTMLElement, options: TestCoreOptions): Slots["Service"] => ({
  mount: (anchorId, component) =>
    (options.unsupported ?? []).includes(anchorId)
      ? Effect.succeed({ _tag: "Unsupported", reason: "unsupported in this test" })
      : Effect.acquireRelease(
          Effect.sync(() =>
            (options.instances?.[anchorId] ?? [{}]).map((props) => {
              const container = document.createElement("section")
              container.dataset["anchor"] = anchorId
              root.append(container)
              const reactRoot = createRoot(container)
              reactRoot.render(createElement(component, props))
              return { container, reactRoot }
            }),
          ),
          (mounted) =>
            Effect.sync(() => {
              for (const { container, reactRoot } of mounted) {
                reactRoot.unmount()
                container.remove()
              }
            }),
        ).pipe(Effect.as({ _tag: "Mounted" } as const)),
})

/** Loads `plugins` in order in a fresh host; `close` disposes everything. */
const startHost = async (plugins: ReadonlyArray<Plugin>) => {
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  let statuses: ReadonlyArray<PluginStatus> = []
  await act(async () => {
    statuses = await Effect.runPromise(Effect.forEach(plugins, (plugin) => host.load(plugin, {})))
  })
  const close = () =>
    act(async () => {
      await Effect.runPromise(Scope.close(scope, Exit.void))
    })
  return { statuses, close }
}

const visibleNames = (
  sidebar: ReadonlyArray<SidebarTree>,
  filters: ReadonlyArray<SidebarFilter>,
) => {
  const names: Array<string> = []
  for (const tree of sidebar) {
    const shown = visibility(tree, filters)
    if (shown.project) names.push(tree.project.name)
    names.push(...tree.chats.filter((_, i) => shown.chats[i] === true).map((chat) => chat.title))
  }
  return names
}

/** Doubles of every core service, kept by the test core so tests can drive them. */
const makeState = (root: HTMLElement, options: TestCoreOptions) => {
  const panels = new Map<string, RegisteredPanel>()
  const native = options.native ?? true
  const tabs = fakeTabs(root, panels, {
    supported: !(options.unsupported ?? []).includes("tabs"),
    ...(options.appTabs === undefined ? {} : { appTabs: options.appTabs }),
  })
  return {
    filters: new Set<SidebarFilter>(),
    stored: new Map<string, string>(),
    events: makeEventBus(),
    ...fakeSessions(root, options),
    composer: fakeComposer(),
    workspace: fakeWorkspace(),
    agent: fakeAgentSettings(),
    notifications: fakeNotifications(),
    approvals: testApprovals(options.approvalTimeout ?? 3000),
    panels: elementPanels(root, panels, tabs),
    tabs,
    contextMenu: fakeContextMenu(native),
    window: fakeAppWindow(native),
    shortcuts: fakeShortcuts(native),
  }
}

const corePlugin = (
  root: HTMLElement,
  options: TestCoreOptions,
  state: ReturnType<typeof makeState>,
) =>
  definePlugin({
    id: "test-core",
    config: Schema.Struct({}),
    setup: () =>
      Effect.all([
        provide(Slots, elementSlots(root, options)),
        provide(Sidebar, {
          addFilter: (filter) =>
            Effect.acquireRelease(
              Effect.sync(() => state.filters.add(filter)),
              () => Effect.sync(() => state.filters.delete(filter)),
            ),
        }),
        provide(Settings, memorySettings(state.stored)),
        provide(Events, state.events),
        provide(ConversationState, { current: state.conversation }),
        provide(
          ChatNavigation,
          fakeChatNavigation(
            state.conversation,
            state.events,
            options.unsupported?.includes("chatNavigation") !== true,
          ),
        ),
        provide(Approvals, state.approvals.engine.service),
        provide(Composer, state.composer.service),
        provide(Workspace, state.workspace),
        provide(AgentSettings, state.agent.service),
        provide(AppServer, fakeAppServer(options.appServer ?? {})),
        state.publishSessions,
        provide(Panels, state.panels),
        provide(Tabs, state.tabs.service),
        provide(Notifications, state.notifications.service),
        provide(ContextMenu, state.contextMenu.service),
        provide(AppWindow, state.window.service),
        provide(Shortcuts, state.shortcuts.service),
      ]),
  })

/** Emits an event inside act(), as the core would. */
const emitter =
  (events: Events["Service"]) =>
  <A,>(event: EventType<A>, payload: A) => {
    act(() => {
      Effect.runSync(events.emit(event, payload))
    })
  }

/**
 * In-memory core for plugin tests (requires a DOM such as Happy DOM). Anchors render into
 * `anchor(id)` elements, the sidebar, chats and agent settings are plain data, events are
 * emitted by the test: no Codex DOM nor app-server is involved.
 */
export const testCore = (options: TestCoreOptions = {}) => {
  // Tell React that updates are wrapped in act() (what Testing Library does for render()).
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  const root = document.createElement("div")
  document.body.append(root)
  const state = makeState(root, options)
  const core = corePlugin(root, options, state)
  const query = (selector: string) => root.querySelector<HTMLElement>(selector)
  const emit = emitter(state.events)
  return {
    /** Loads the test core then `plugins`; statuses are those of `plugins`. */
    start: async (...plugins: ReadonlyArray<Plugin>) => {
      const started = await startHost([core, ...plugins])
      return { statuses: started.statuses.slice(1), close: started.close }
    },
    dispose: root.remove.bind(root),
    /** Element hosting what is mounted on `anchorId`, or null. */
    anchor: (anchorId: string) => query(`[data-anchor="${anchorId}"]`),
    /** Every instance mounted on `anchorId` (one per entry of `instances`). */
    anchors: (anchorId: string) => [
      ...root.querySelectorAll<HTMLElement>(`[data-anchor="${anchorId}"]`),
    ],
    /** Element of an open panel ("<plugin>/<panel>"), or null. */
    panel: (key: string) => query(`[data-panel="${key}"]`),
    /** The tab strip: `view()`, `tab(key)`, `destinations()`, `navigate(label)`. */
    tabs: state.tabs.handle,
    /** Emits an event (a Codex event such as Conversation.TurnCompleted, or a plugin event). */
    emit,
    /** State of the chat on screen, settable by the test (wrap changes in act). */
    conversation: state.conversation,
    ...chatControls(state.conversation, state.approvals, emit),
    /** Draft of the composer, and `submit(text)` to get the prompt after transforms. */
    composer: { draft: state.composer.draft, submit: state.composer.submit },
    workspace: state.workspace,
    ...state.controls,
    /** Agent settings: `current` and `models` are settable, `updates` records requests. */
    agent: {
      current: state.agent.current,
      models: state.agent.models,
      updates: state.agent.updates,
    },
    /** Notifications shown by plugins, in order. */
    notices: state.notifications.notices,
    /** Names of the sidebar projects and chats kept by the active filters. */
    visibleSidebar: () => visibleNames(options.sidebar ?? [], [...state.filters]),
    /** Persisted settings, keyed "<plugin id>/<setting key>" (JSON text). */
    stored: state.stored,
    ...nativeAccess(state),
  }
}
/** Test accessors of the native doubles (menus, windows, shortcuts). */
const nativeAccess = (state: ReturnType<typeof makeState>) => ({
  /** Context menus: open(...targets) lists the plugin entries (select() runs one). */
  contextMenu: { open: state.contextMenu.open },
  /** Windows: state("current" | "<plugin>/<panel>") is settable; actions are recorded. */
  window: { state: state.window.state, actions: state.window.actions },
  /** Window shortcuts: press("Mod+K") runs the matching one; registered() lists the keys. */
  shortcuts: { press: state.shortcuts.press, registered: state.shortcuts.registered },
})
