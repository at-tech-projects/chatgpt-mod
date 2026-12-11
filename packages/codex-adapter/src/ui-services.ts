import type { Notifications, Panels, Sidebar, Slots } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { addStyle, type DomWatcher, watchDom } from "./dom.ts"
import { mountToaster, notifications } from "./notifications.ts"
import { makePanels } from "./panels.ts"
import type { BuildProfile } from "./profiles.ts"
import { makeSettingsPage, REPLACED_ATTRIBUTE } from "./settings-page.ts"
import { HIDDEN_ATTRIBUTE, makeSidebar } from "./sidebar.ts"
import { makeSlots } from "./slots.ts"
import type { CoreBridge } from "./traffic.ts"

interface UiServices {
  readonly slots: Slots["Service"]
  readonly sidebar: Sidebar["Service"]
  readonly panels: Panels["Service"]
  readonly notifications: Notifications["Service"]
  /** Observer of the page shared by every part of the core. */
  readonly watcher: DomWatcher
}

/** What the core adds to the page: anchors, sidebar filters, the Mods settings page, panels. */
export const makeUiServices = (
  doc: Document,
  profile: BuildProfile,
  bridge: CoreBridge | undefined,
  windowPanel: string | null,
) =>
  Effect.gen(function* () {
    const watcher = yield* watchDom(doc, profile.watchedAttributes)
    yield* addStyle(
      doc,
      `[${HIDDEN_ATTRIBUTE}], [${REPLACED_ATTRIBUTE}] { display: none !important; }`,
    )
    // Before the slots: the settings section anchor lives in the page it creates.
    yield* makeSettingsPage(doc, profile, watcher)
    yield* mountToaster(doc)
    return {
      notifications,
      watcher,
      slots: yield* makeSlots(doc, profile, watcher),
      sidebar: yield* makeSidebar(doc, profile, watcher),
      panels: yield* makePanels(doc, bridge, windowPanel),
    } satisfies UiServices
  })
