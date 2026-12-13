import type { TabInfo, TabsView } from "@chatgpt-mod/sdk"

import { prop } from "../codex-react/reflect.ts"
import type { TabsProfile } from "../profiles.ts"
import type { ChatScope, Controller } from "./native.ts"
import { keyOfTab, placeholderKey } from "./plugin-type.ts"
import { visibleIsland } from "./visibility.ts"

/** A tab of the strip as the core sees it: public info, and the app's id to act on it. */
export interface StripTab {
  readonly info: TabInfo
  readonly nativeId: string
  /** Panel key of a saved plugin tab still shown as the app's placeholder. */
  readonly placeholder: string | undefined
}

const titleOf = (doc: Document, profile: TabsProfile, entry: unknown, id: string) => {
  const title = prop(entry, "title")
  if (typeof title === "string" && title !== "") return title
  const element = [...doc.querySelectorAll(profile.tabTitle.selector)].find(
    (candidate) => candidate.getAttribute(profile.tabTitle.idAttribute) === id,
  )
  return element?.textContent.trim() ?? id
}

const stripTab = (doc: Document, profile: TabsProfile, entry: unknown): StripTab | undefined => {
  const nativeId = prop(entry, "tabId")
  if (typeof nativeId !== "string") return undefined
  const placeholder = placeholderKey(entry, profile.registry.probeKind)
  const key = keyOfTab(nativeId) ?? placeholder
  const info: TabInfo = {
    id: key ?? nativeId,
    title: titleOf(doc, profile, entry, nativeId),
    plugin: key === undefined ? null : (key.split("/")[0] ?? null),
    closable: prop(entry, "isClosable") === true,
  }
  return { info, nativeId, placeholder }
}

/** The strip of the chat scope, in order, with the selected tab and the layout. */
export const readStrip = (
  doc: Document,
  profile: TabsProfile,
  controller: Controller,
  scope: ChatScope,
) => {
  const entries = scope.get(controller.tabs)
  const tabs = (Array.isArray(entries) ? entries : []).flatMap(
    (entry: unknown) => stripTab(doc, profile, entry) ?? [],
  )
  const activeId = prop(scope.get(controller.active), "tabId")
  const selected = tabs.find((tab) => tab.nativeId === activeId)?.info
  // Codex can keep activeTab$ selected while hiding or unmounting its pane.
  const active =
    selected && (selected.plugin === null || visibleIsland(doc, profile, selected.id))
      ? selected.id
      : null
  const layout = doc.querySelector(profile.layout.selector)?.getAttribute(profile.layout.attribute)
  const view: TabsView = {
    tabs: tabs.map((tab) => tab.info),
    active,
    fullView: active !== null && layout === profile.layout.full,
  }
  return { tabs, view }
}

export const EMPTY_VIEW: TabsView = { tabs: [], active: null, fullView: false }

export const sameView = (a: TabsView, b: TabsView) => JSON.stringify(a) === JSON.stringify(b)
