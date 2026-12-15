import { act } from "@testing-library/react"
import * as React from "react"
import * as ReactDomClient from "react-dom/client"

import { setFakeModules } from "../fixtures/fake-app-runtime.ts"
import { type AppScope, type AppTab, controllerModules, makeScope, tabsOf } from "./controller.ts"

/** A tab type as the app's registry keeps it (the adapter registers the plugin tab type). */
interface RegisteredType {
  readonly kind: string
  readonly paneWidth?: (props: unknown) => Split | undefined
  readonly durableRoute?: {
    readonly serialize: (scope: unknown, props: unknown) => unknown
    readonly restore: (request: unknown) => Promise<boolean>
    readonly shouldPersist?: () => boolean
  }
}

type Split = { storageKey: string; defaultWidth: number } | { initialWidth(px: number): number }

/** The app's registry of tab types, with the type it always registers. */
export const kinds = new Map<string, RegisteredType>()
function lookup(kind: string) {
  return kinds.get(kind)
}
function register(type: RegisteredType) {
  if (!kinds.has(type.kind)) kinds.set(type.kind, type)
}

const Scope = React.createContext<unknown>(null)

/**
 * Renders the tabs of the strip with their type's Component, like the app's tab panel: only the
 * selected tab of a shown panel is visible.
 */
const Strip = ({ scope }: { readonly scope: AppScope }) => {
  const tabs = React.useSyncExternalStore(scope.subscribe, () => tabsOf(scope))
  const active = React.useSyncExternalStore(scope.subscribe, scope.active)
  const visible = React.useSyncExternalStore(scope.subscribe, scope.visible)
  return tabs.map((tab) => {
    const Component = tab.tabType.Component
    const isActive = tab.tabId === active?.tabId
    return Component === undefined ? null : (
      <section key={tab.tabId} data-tab={tab.tabId}>
        <Component
          {...tab.props}
          tabId={tab.tabId}
          isActive={isActive}
          isVisible={visible && isActive}
        />
      </section>
    )
  })
}

const Shell = ({ scope }: { readonly scope: AppScope }) => {
  const [layout, setLayout] = React.useState("split")
  return (
    <Scope value={scope}>
      <nav>
        <div>
          <div>
            <button type="button" data-sidebar-destination="builtin:home" />
          </div>
          <button type="button" data-sidebar-destination="builtin:automations" />
        </div>
      </nav>
      <div data-app-shell-workspace-layout={layout}>
        <button
          type="button"
          data-app-shell-workspace-layout-toggle="right-panel"
          onClick={() => {
            setLayout((current) => (current === "full" ? "split" : "full"))
          }}
        />
        <main data-app-shell-main-surface="">
          <Strip scope={scope} />
        </main>
      </div>
    </Scope>
  )
}

export const startApp = (initial: ReadonlyArray<AppTab> = []) => {
  kinds.clear()
  kinds.set("unrestored-route", { kind: "unrestored-route" })
  setFakeModules({
    ...controllerModules,
    registry: { exports: { Br: lookup, nO: register } },
  })
  const script = document.createElement("script")
  script.setAttribute("type", "module")
  const file = `${import.meta.dir}/../fixtures/fake-app-runtime.ts`
  script.setAttribute("src", Bun.pathToFileURL(file).href)
  document.head.append(script)
  const scope = makeScope(initial)
  const root = document.createElement("div")
  document.body.append(root)
  act(() => {
    ReactDomClient.createRoot(root).render(<Shell scope={scope} />)
  })
  return scope
}
