import { Effect } from "effect"
import { createElement } from "react"
import { createRoot } from "react-dom/client"

import {
  type AppServer,
  AppServerError,
  type Chat,
  type ConversationSnapshot,
  type Loadable,
  type Notice,
  type Notifications,
  type Panels,
  type Project,
  type RegisteredPanel,
  type Tabs,
  writable,
} from "../../index.ts"
import { SURFACE_ATTRIBUTES } from "./attributes.ts"

export const fakeConversation = () =>
  writable<ConversationSnapshot>({ chatId: null, running: false, lastTurn: null, items: [] })

export const fakeWorkspace = () => ({
  projects: writable<Loadable<ReadonlyArray<Project>>>({ status: "ready", value: [] }),
  chats: writable<Loadable<ReadonlyArray<Chat>>>({ status: "ready", value: [] }),
  refresh: Effect.void,
})

/** App-server double answering from `handlers` (method → result); others fail. */
export const fakeAppServer = (
  handlers: Readonly<Record<string, (params: unknown) => unknown>>,
): AppServer["Service"] => ({
  request: (method, params) => {
    const handler = handlers[method]
    return handler === undefined
      ? Effect.fail(new AppServerError({ method, message: "not handled by the test" }))
      : Effect.sync(() => handler(params))
  },
  notifications: () => Effect.void,
  interceptRequests: () => Effect.succeed({ _tag: "Supported" } as const),
})

/** What panels need from the tabs double: opening the "tab" placement, updating open tabs. */
interface PanelTabs {
  readonly service: Tabs["Service"]
  /** Shows the registered content of the open tab `key` again, or the notice after unregister. */
  readonly refresh: (key: string) => void
}

/** Renders a panel into a new element of `root`; returns what removes it. */
const showPanel = (root: HTMLElement, key: string, panel: RegisteredPanel) => {
  const element = document.createElement("aside")
  element.setAttribute(SURFACE_ATTRIBUTES.panel, key)
  root.append(element)
  const reactRoot = createRoot(element)
  reactRoot.render(createElement(panel.component, {}))
  return () => {
    reactRoot.unmount()
    element.remove()
  }
}

/**
 * Panels rendered into elements of `root` (SURFACE_ATTRIBUTES.panel = "<plugin>/<panel>"); the
 * "tab" placement goes to the tabs double. `registry` is shared with it. Unregistering closes the
 * side panel and leaves an open tab in place, as Codex does (docs/adr/0023).
 */
export const elementPanels = (
  root: HTMLElement,
  registry: Map<string, RegisteredPanel>,
  tabs: PanelTabs,
): Panels["Service"] => {
  const shown = new Map<string, () => void>()
  const opened = writable<ReadonlyArray<string>>([])
  const close = (key: string) => {
    shown.get(key)?.()
    shown.delete(key)
    opened.set(opened.get().filter((entry) => entry !== key))
  }
  return {
    register: (panel) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const key = `${panel.owner.id}/${panel.id}`
          registry.set(key, panel)
          tabs.refresh(key)
          return key
        }),
        (key) =>
          Effect.sync(() => {
            registry.delete(key)
            close(key)
            tabs.refresh(key)
          }),
      ).pipe(Effect.asVoid),
    open: (plugin, id, placement) => {
      if (placement === "tab") return tabs.service.open(plugin, id)
      return Effect.sync(() => {
        const key = `${plugin}/${id}`
        const panel = registry.get(key)
        if (panel === undefined)
          return { _tag: "Unsupported", reason: `${key} is not registered` } as const
        if (shown.has(key)) return { _tag: "Supported" } as const
        shown.set(key, showPanel(root, key, panel))
        opened.set([...opened.get(), key])
        return { _tag: "Supported" } as const
      })
    },
    close: (plugin, id) =>
      Effect.sync(() => {
        close(`${plugin}/${id}`)
      }),
    opened,
  }
}

/** Notifications double: what plugins showed, in order. */
export const fakeNotifications = () => {
  const notices: Array<Notice> = []
  const service: Notifications["Service"] = {
    show: (notice) =>
      Effect.sync(() => {
        notices.push(notice)
      }),
  }
  return { service, notices }
}
