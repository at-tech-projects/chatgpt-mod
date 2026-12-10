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

import { Settings } from "../settings.ts"
import { Sidebar, type SidebarFilter, type SidebarTree, visibility } from "../sidebar.ts"
import { Slots } from "../slots.tsx"

interface TestCoreOptions {
  /** Sidebar content seen by filters. */
  readonly sidebar?: ReadonlyArray<SidebarTree>
  /** Anchor ids to report as unsupported, to test degradation. */
  readonly unsupported?: ReadonlyArray<string>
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

const elementSlots = (root: HTMLElement, unsupported: ReadonlyArray<string>): Slots["Service"] => ({
  mount: (anchorId, component) =>
    unsupported.includes(anchorId)
      ? Effect.succeed({ _tag: "Unsupported", reason: "unsupported in this test" })
      : Effect.acquireRelease(
          Effect.sync(() => {
            const container = document.createElement("section")
            container.dataset["anchor"] = anchorId
            root.append(container)
            const reactRoot = createRoot(container)
            reactRoot.render(createElement(component, {}))
            return { container, reactRoot }
          }),
          ({ container, reactRoot }) =>
            Effect.sync(() => {
              reactRoot.unmount()
              container.remove()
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

/**
 * In-memory core for plugin tests (requires a DOM such as Happy DOM). Anchors render into
 * `anchor(id)` elements and the sidebar is plain data: no Codex DOM is involved.
 */
export const testCore = (options: TestCoreOptions = {}) => {
  // Tell React that updates are wrapped in act() (what Testing Library does for render()).
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  const filters = new Set<SidebarFilter>()
  const stored = new Map<string, string>()
  const root = document.createElement("div")
  document.body.append(root)

  const core = definePlugin({
    id: "test-core",
    config: Schema.Struct({}),
    setup: () =>
      Effect.all([
        provide(Slots, elementSlots(root, options.unsupported ?? [])),
        provide(Sidebar, {
          addFilter: (filter) =>
            Effect.acquireRelease(
              Effect.sync(() => filters.add(filter)),
              () => Effect.sync(() => filters.delete(filter)),
            ),
        }),
        provide(Settings, memorySettings(stored)),
      ]),
  })

  return {
    /** Loads the test core then `plugins`; statuses are those of `plugins`. */
    start: async (...plugins: ReadonlyArray<Plugin>) => {
      const started = await startHost([core, ...plugins])
      return { statuses: started.statuses.slice(1), close: started.close }
    },
    /** Element hosting what is mounted on `anchorId`, or null. */
    anchor: (anchorId: string) => root.querySelector<HTMLElement>(`[data-anchor="${anchorId}"]`),
    /** Names of the sidebar projects and chats kept by the active filters. */
    visibleSidebar: () => visibleNames(options.sidebar ?? [], [...filters]),
    /** Persisted settings, keyed "<plugin id>/<setting key>" (JSON text). */
    stored,
  }
}
