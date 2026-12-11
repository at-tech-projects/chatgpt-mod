import type { Notifications, Sidebar, Slots } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { addStyle, type DomWatcher } from "./dom.ts"
import { mountToaster, notifications } from "./notifications.ts"
import type { BuildProfile } from "./profiles.ts"
import { makeSettingsPage, REPLACED_ATTRIBUTE } from "./settings-page.ts"
import { HIDDEN_ATTRIBUTE, makeSidebar } from "./sidebar.ts"
import { makeSlots } from "./slots.ts"
import { makeSurfaces, type Surfaces } from "./surfaces.ts"
import type { CoreBridge } from "./traffic.ts"

interface UiServices extends Surfaces {
  readonly slots: Slots["Service"]
  readonly sidebar: Sidebar["Service"]
  readonly notifications: Notifications["Service"]
}

/** What the core adds to the page: anchors, sidebar filters, the Mods settings page, panels, tabs. */
export const makeUiServices = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  bridge: CoreBridge | undefined,
  windowPanel: string | null,
) =>
  Effect.gen(function* () {
    yield* addStyle(
      doc,
      `[${HIDDEN_ATTRIBUTE}], [${REPLACED_ATTRIBUTE}] { display: none !important; }`,
    )
    // Before the slots: the settings section anchor lives in the page it creates.
    yield* makeSettingsPage(doc, profile, watcher)
    yield* mountToaster(doc)
    const surfaces = yield* makeSurfaces(doc, profile, watcher, { bridge, windowPanel })
    return {
      notifications,
      slots: yield* makeSlots(doc, profile, watcher),
      sidebar: yield* makeSidebar(doc, profile, watcher),
      ...surfaces,
    } satisfies UiServices
  })
