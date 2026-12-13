import type { Panels, Tabs } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { type CodexUiStatus, resolveCodexUi } from "../codex-react/index.ts"
import type { DomWatcher } from "../page/dom.ts"
import type { BuildProfile } from "../profiles.ts"
import { makeTabs, type TabsHandle } from "../tabs/service.ts"
import type { CoreBridge } from "../traffic/channel.ts"
import { makePanelRegistry } from "./panel-registry.ts"
import { makePanels } from "./panels.ts"

export interface Surfaces {
  readonly panels: Panels["Service"]
  readonly tabs: Tabs["Service"]
  /** Internal: what the conformance probe checks about the tabs. */
  readonly tabsReport: TabsHandle["report"]
  /** The app's own React (docs/adr/0016), resolved once; the probes use it too. */
  readonly codexUi: CodexUiStatus
}

/**
 * Where plugin content shows outside anchors: side panels, windows and tabs share one registry
 * of panels; the "tab" placement of Panels is the Tabs service (docs/adr/0022).
 */
export const makeSurfaces = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  env: {
    readonly bridge: CoreBridge | undefined
    readonly windowPanel: string | null
  },
) =>
  Effect.gen(function* () {
    const codexUi = yield* resolveCodexUi(doc, profile)
    const registry = makePanelRegistry()
    const tabs = yield* makeTabs(doc, profile, watcher, codexUi, registry, env.windowPanel)
    const panels = yield* makePanels(doc, env.bridge, env.windowPanel, registry, (plugin, panel) =>
      tabs.service.open(plugin, panel),
    )
    return { panels, tabs: tabs.service, tabsReport: tabs.report, codexUi } satisfies Surfaces
  })
