import * as React from "react"
import * as ReactDom from "react-dom"
import * as ReactDomClient from "react-dom/client"

export interface AppTab {
  readonly tabId: string
  readonly title: string
  readonly kind?: string
  readonly isClosable: boolean
  readonly tabType: { readonly Component?: React.ComponentType<Record<string, unknown>> }
  readonly props?: object
  readonly durableRoute?: object
}

const TABS = {}
export const ACTIVE = {}

/** The chat's store, as the app's scopes: get/watch on atoms and the chat id in `value`. */
export const makeScope = (initial: ReadonlyArray<AppTab>) => {
  let tabs = initial
  let active: AppTab | undefined
  let visible = true
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const read = (atom: unknown): unknown => {
    if (atom === TABS) return tabs
    return atom === ACTIVE ? active : undefined
  }
  return {
    value: { clientThreadId: "client-new-thread:1", routeConversationId: "A" },
    get: read,
    tabs: () => tabs,
    active: () => active,
    visible: () => visible,
    setVisible: (next: boolean) => {
      visible = next
      notify()
    },
    setTabs: (next: ReadonlyArray<AppTab>) => {
      tabs = next
      notify()
    },
    setActive: (tab: AppTab | undefined) => {
      active = tab
      notify()
    },
    watch: (listener: (reader: { get: typeof read }) => void) => {
      const run = () => {
        listener({ get: read })
      }
      run()
      listeners.add(run)
      return () => listeners.delete(run)
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type AppScope = ReturnType<typeof makeScope>
export const tabsOf = (scope: AppScope) => scope.tabs()

const objectOr = (value: unknown) => (typeof value === "object" && value !== null ? value : {})

/** The app's tab panel controller ("right"): its methods take the scope first. */
export const controller = {
  panelId: "right",
  tabs$: TABS,
  activeTab$: ACTIVE,
  openTab: (scope: AppScope, tabType: AppTab["tabType"], options: Record<string, unknown>) => {
    const id = String(options["id"])
    const tab: AppTab = {
      tabId: id,
      title: String(options["title"]),
      kind: String(options["kind"]),
      isClosable: true,
      tabType,
      props: objectOr(options["props"]),
    }
    const tabs = scope.tabs()
    const known = tabs.some((entry) => entry.tabId === id)
    scope.setTabs(known ? tabs.map((entry) => (entry.tabId === id ? tab : entry)) : [...tabs, tab])
    if (options["revealAndFocus"] === true) {
      scope.setActive(tab)
      scope.setVisible(true)
    }
    return id
  },
  closeTab: (scope: AppScope, id: string) => {
    scope.setTabs(scope.tabs().filter((tab) => tab.tabId !== id))
  },
  activateTab: (scope: AppScope, id: string) => {
    scope.setActive(scope.tabs().find((tab) => tab.tabId === id))
  },
}

export const controllerModules = {
  r1: { exports: React },
  r2: { exports: ReactDomClient },
  r3: { exports: ReactDom },
  shell: { exports: { It: controller } },
}
