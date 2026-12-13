import type { Notifications, Sidebar, Slots } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeSettingsPage, REPLACED_ATTRIBUTE } from "./mods-settings/mount.ts"
import { addStyle, type DomWatcher, watchDom } from "./page/dom.ts"
import { mountToaster, notifications } from "./page/notifications.ts"
import { HIDDEN_ATTRIBUTE, makeSidebar } from "./page/sidebar.ts"
import { makeSlots } from "./page/slots.ts"
import type { BuildProfile } from "./profiles.ts"
import { makeSurfaces, type Surfaces } from "./surfaces/surfaces.ts"
import type { CoreBridge } from "./traffic/channel.ts"

interface UiServices extends Surfaces {
  readonly slots: Slots["Service"]
  readonly sidebar: Sidebar["Service"]
  readonly notifications: Notifications["Service"]
  /** Observer of the page shared by every part of the core. */
  readonly watcher: DomWatcher
}

/** What the core adds to the page: anchors, sidebar filters, the Mods settings page, panels, tabs. */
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
    // Before the slots: the settings section anchor lives in the page it creates, and the slots
    // render settings sections only for the page that is open in its directory.
    const mods = yield* makeSettingsPage(doc, profile, watcher)
    yield* mountToaster(doc)
    const surfaces = yield* makeSurfaces(doc, profile, watcher, { bridge, windowPanel })
    return {
      notifications,
      watcher,
      slots: yield* makeSlots(doc, profile, watcher, mods),
      sidebar: yield* makeSidebar(doc, profile, watcher),
      ...surfaces,
    } satisfies UiServices
  })
