import type { AppWindow, ContextMenu, Shortcuts } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { type Check, nativeChecks } from "../conformance/native.ts"
import { makeContextMenu } from "../context-menu/index.ts"
import type { DomWatcher } from "../page/dom.ts"
import type { BuildProfile } from "../profiles.ts"
import type { CoreBridge } from "../traffic/channel.ts"
import { makeShortcuts } from "./shortcuts.ts"
import { makeAppWindow } from "./window-control.ts"

interface NativeServices {
  readonly contextMenu: ContextMenu["Service"]
  readonly appWindow: AppWindow["Service"]
  readonly shortcuts: Shortcuts["Service"]
  /** Live checks of these capabilities (conformance probe). */
  readonly conformance: Effect.Effect<ReadonlyArray<Check>>
}

/** Context menus, window controls and window-wide shortcuts (docs/adr/0020, 0021). */
export const makeNativeServices = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  bridge: CoreBridge | undefined,
) =>
  Effect.gen(function* () {
    const menus = yield* makeContextMenu(doc, profile, watcher, bridge)
    return {
      contextMenu: menus.service,
      appWindow: yield* makeAppWindow(bridge),
      shortcuts: yield* makeShortcuts(doc.defaultView ?? window, bridge),
      conformance: nativeChecks({ doc, profile, bridge, menus }),
    } satisfies NativeServices
  })
