import { diagnoseAnchors, makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { Anchors } from "@chatgpt-mod/sdk"

import { readBridge, windowPanelOf } from "./bridge.ts"
import { installHost } from "./host-api.ts"
import { sharedModules } from "./modules.ts"

const anchorIds = Object.values(Anchors).flatMap(
  (group: Readonly<Record<string, { readonly id: string }>>) =>
    Object.values(group).map((anchor) => anchor.id),
)

const bridge = readBridge(globalThis)
const windowPanel = windowPanelOf(location.search)
const adapter = makeCodexAdapter({ bridge, windowPanel })

installHost(sharedModules, {
  plugins: (boot) => [
    { plugin: adapter, config: { appVersion: boot.appVersion, settings: boot.settings } },
  ],
  diagnose: (appVersion) => ({
    ...diagnoseAnchors(document, appVersion, anchorIds),
    bridge: bridge !== undefined,
    windowPanel,
  }),
})
