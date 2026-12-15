import { diagnoseAnchors, locateSurfaces, makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { Anchors } from "@chatgpt-mod/sdk"

import { readBridge, windowPanelOf } from "./bridge.ts"
import { installHost } from "./host-api.ts"
import { sharedModules } from "./modules.ts"

const anchorIds = Object.values(Anchors).flatMap(
  (group: Readonly<Record<string, { readonly id: string }>>) =>
    Object.values(group).map((anchor) => anchor.id),
)

const CORE_ID = "codex-adapter"
const bridge = readBridge(globalThis)
const windowPanel = windowPanelOf(location.search)
const reported: Record<string, unknown> = {}
const probes = new Map<string, () => Promise<unknown>>()
const adapter = makeCodexAdapter({
  bridge,
  windowPanel,
  report: (key, value) => {
    reported[key] = value
  },
  probe: (name, run) => {
    probes.set(name, run)
  },
})

installHost(sharedModules, {
  plugins: (boot) => [
    {
      plugin: adapter,
      config: { appVersion: boot.appVersion, settings: boot.settings, core: boot.configs[CORE_ID] },
    },
  ],
  diagnose: (appVersion) => ({
    ...diagnoseAnchors(document, appVersion, anchorIds),
    bridge: bridge !== undefined,
    windowPanel,
    probes: [...probes.keys()],
    ...reported,
  }),
  probe: (name) => probes.get(name)?.() ?? Promise.reject(new Error(`unknown probe ${name}`)),
  locate: (target) => locateSurfaces(document, target),
})
