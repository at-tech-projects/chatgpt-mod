import type { KnipConfig } from "knip"

const issues = [
  "files",
  "dependencies",
  "devDependencies",
  "optionalPeerDependencies",
  "unlisted",
  "binaries",
  "unresolved",
  "exports",
  "nsExports",
  "types",
  "nsTypes",
  "enumMembers",
  "namespaceMembers",
  "duplicates",
  "catalog",
  "catalogReferences",
  "cycles",
] as const

/**
 * Package "exports" are detected as entries automatically; list only extra entry files.
 * sdk and ui are the public API for plugins built outside this repository, so their entry
 * exports are not required to have an internal consumer (docs/adr/0006-regle-d-or.md).
 */
const workspace = (
  entries: ReadonlyArray<string>,
  options: { readonly publicApi?: boolean } = {},
) => ({
  entry: [...entries.map((entry) => `${entry}!`), "test/**/*.test.{ts,tsx}"],
  project: ["src/**!", "test/**"],
  ...(options.publicApi === true ? { includeEntryExports: false } : {}),
})

const config: KnipConfig = ({ production }) => ({
  include: [...issues],
  includeEntryExports: production !== true,
  ignoreExportsUsedInFile: production === true,
  treatConfigHintsAsErrors: true,
  treatTagHintsAsErrors: true,
  workspaces: {
    ".": {
      entry: ["playwright.config.ts"],
      project: ["*.config.ts"],
      // Viseur is an optional local executable registered with bun link (ADR 0043).
      ...(production === true ? {} : { ignoreBinaries: ["viseur"] }),
    },
    "apps/docs": workspace(["src/main.ts", "src/client.ts"]),
    "apps/patcher": workspace([]),
    "apps/preview": workspace([]),
    "packages/cdp": workspace([]),
    "packages/codex-adapter": workspace([]),
    "packages/loader": workspace([
      "src/main/index.ts",
      "src/preload/index.ts",
      "src/renderer/index.ts",
    ]),
    "packages/protocol": workspace([]),
    "packages/runtime": workspace([]),
    "packages/scripted-model": workspace([]),
    "packages/sdk": workspace([], { publicApi: true }),
    "packages/shared": workspace([]),
    "packages/ui": workspace([], { publicApi: true }),
    "plugins/**": {
      ...workspace([]),
      // Playwright runs the scenarios of test/playwright only (playwright.config.ts). A *.pw.ts
      // file elsewhere or without one of the two suffixes runs nowhere: Knip reports it. A single
      // pattern, since a separate one for scenarios would match nothing in most plugins.
      entry: [
        "{test/**/*.{test.ts,test.tsx,visual.ts},test/playwright/**/*.{component,desktop}.pw.ts}",
      ],
    },
    "tools/playwright": {
      // Exception to docs/adr/0001, explained in docs/adr/0042: the harness serves the *.pw.ts
      // scenarios of the plugins, and the repository has none yet.
      ...workspace([], { publicApi: true }),
      entry: ["test/**/*.{test.ts,component.pw.ts,desktop.pw.ts}"],
    },
    "tools/devtools": workspace(["src/main.ts"]),
    // page.tsx is bundled by build.ts for the headless browser.
    "tools/visual": workspace(["src/main.ts", "src/page.tsx", "src/serve/probe.tsx"]),
  },
})

export default config
