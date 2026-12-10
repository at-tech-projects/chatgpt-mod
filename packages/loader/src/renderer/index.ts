import { codexAdapter, diagnoseAnchors } from "@chatgpt-mod/codex-adapter"
import { Anchors } from "@chatgpt-mod/sdk"

import { installHost } from "./host-api.ts"
import { sharedModules } from "./modules.ts"

const anchorIds = Object.values(Anchors).flatMap(
  (group: Readonly<Record<string, { readonly id: string }>>) =>
    Object.values(group).map((anchor) => anchor.id),
)

installHost(sharedModules, {
  plugins: (appVersion) => [{ plugin: codexAdapter, config: { appVersion } }],
  diagnose: (appVersion) => diagnoseAnchors(document, appVersion, anchorIds),
})
