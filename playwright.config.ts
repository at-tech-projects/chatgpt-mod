import {
  sceneBrowser,
  scenesOrigin,
  scenesServer,
  selectsComponents,
} from "@chatgpt-mod/playwright"
import { defineConfig } from "@playwright/test"

// The scene server and the Chromium of the visual suite, only when the components project may
// run. Without a local Chromium, Playwright uses its own: `bunx --bun playwright install chromium`.
const components = selectsComponents()
const browser = components ? sceneBrowser() : undefined

// Scenarios live where Knip and lint accept them: the test/playwright folder of a plugin and the
// tests of the harness. A *.pw.ts file elsewhere runs nowhere, and Knip reports it as unused.
const scenarios = (suffix: string) => [
  `plugins/**/test/playwright/**/*.${suffix}`,
  `tools/playwright/test/**/*.${suffix}`,
]

/**
 * Playwright families of the repository (docs/specs/desktop-testing.md, docs/adr/0042).
 * - components: plugin views rendered with the SDK fakes in a headless Chromium.
 * - desktop: the real patched copy, launched by the patcher and attached over CDP.
 * `bun run test:ui` opens the Playwright interface on every project.
 * @public Read by the Playwright runner.
 */
export default defineConfig({
  testDir: ".",
  // Each project names its files: only *.component.pw.ts and *.desktop.pw.ts are scenarios.
  testIgnore: ["**/node_modules/**", "**/dist/**"],
  outputDir: "tools/playwright/.output/results",
  reporter: [
    ["list"],
    ["html", { outputFolder: "tools/playwright/.output/report", open: "never" }],
  ],
  // References live next to their test file, per project and platform. A desktop test adds the
  // adapter profile of the build to the name: toHaveScreenshot([run.profile, "title-bar.png"]).
  snapshotPathTemplate: "{testFileDir}/__screenshots__/{projectName}/{platform}/{arg}{ext}",
  // A missing reference fails the test before any capture: only the failure screenshot of the
  // page is attached. Only an explicit --update-snapshots (bun run playwright:update, or
  // --update-snapshots=missing as in CI) writes references, to be reviewed before a commit.
  updateSnapshots: "none",
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      scale: "css",
      maxDiffPixelRatio: 0.001,
    },
  },
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  ...(components ? { webServer: scenesServer } : {}),
  projects: [
    {
      name: "components",
      testMatch: scenarios("component.pw.ts"),
      // Same frame as the visual suite: 960 px wide, scale 1, the frozen theme of tools/visual.
      use: {
        baseURL: scenesOrigin,
        viewport: { width: 960, height: 800 },
        deviceScaleFactor: 1,
        ...(browser === undefined ? {} : { launchOptions: { executablePath: browser } }),
      },
    },
    {
      name: "desktop",
      testMatch: scenarios("desktop.pw.ts"),
      // Each file launches its own disposable copy: keep files apart, two copies at most.
      fullyParallel: false,
      workers: 2,
      timeout: 120_000,
      // The harness traces the whole file (traces/<file>.zip). Playwright traces the context of
      // connectOverCDP as soon as it attaches, and a second trace is refused: its own stays off.
      // UI mode and --trace still force it, and the harness then says it has no trace.
      use: { trace: "off" },
    },
  ],
})
