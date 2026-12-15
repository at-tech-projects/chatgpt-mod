import type { Page } from "@playwright/test"
import { Schema } from "effect"

import { platformName, repositoryRoot } from "./platform.ts"

/**
 * Component tests: plugin views and the kit gallery rendered with the SDK fakes in a headless
 * Chromium, served by tools/visual (docs/specs/playwright-components.md).
 */
export type SceneTheme = "dark" | "light"

export interface SceneInfo {
  /** `gallery/<tab>` or `<plugin folder>/<scene file name>`. */
  readonly id: string
  readonly title: string
  /** Plugin folder, or null for the kit gallery. */
  readonly plugin: string | null
  readonly themes: ReadonlyArray<SceneTheme>
}

const Theme = Schema.Literals(["dark", "light"])
const Index = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    plugin: Schema.NullOr(Schema.String),
    themes: Schema.Array(Theme),
  }),
)

const SCENES_PORT = 4174
/** Origin of the scene server, used as baseURL by the components project. */
export const scenesOrigin = `http://127.0.0.1:${String(SCENES_PORT)}`
const visualMain = `${repositoryRoot}/tools/visual/src/main.ts`
// The runner lists the scenes first. Its workers inherit the list and declare the same tests.
const CACHE = "CHATGPT_MOD_SCENE_INDEX"

/**
 * The scene index, synchronously, so a test file can declare one test per scene. It comes from
 * the same discovery as the server (`bun run tools/visual/src/main.ts scenes`).
 */
export const listScenes = (): ReadonlyArray<SceneInfo> => {
  let json = Bun.env[CACHE]
  if (json === undefined) {
    const result = Bun.spawnSync([Bun.argv[0] ?? "bun", visualMain, "scenes"], {
      cwd: repositoryRoot,
    })
    if (result.exitCode !== 0) throw new Error(`scene index failed: ${result.stderr.toString()}`)
    json = result.stdout.toString()
    Bun.env[CACHE] = json
  }
  return Schema.decodeSync(Schema.fromJsonString(Index))(json)
}

/** Web server entry of the components project: started once, reused when already listening. */
export const scenesServer = {
  command: `bun run tools/visual/src/main.ts serve --port ${String(SCENES_PORT)}`,
  cwd: repositoryRoot,
  url: `${scenesOrigin}/scenes.json`,
  reuseExistingServer: true,
  timeout: 60_000,
} as const

/**
 * False only when every --project filter of the command line names the desktop project, so a
 * desktop run does not start the scene server. A pattern or another name keeps it.
 */
export const selectsComponents = (argv: ReadonlyArray<string> = Bun.argv) => {
  const projects = argv.flatMap((arg, at) =>
    arg === "--project"
      ? [argv[at + 1] ?? ""]
      : arg.startsWith("--project=")
        ? [arg.slice("--project=".length)]
        : [],
  )
  return projects.length === 0 || projects.some((name) => name !== "desktop")
}

const candidates = (env: Readonly<Record<string, string | undefined>>) => {
  const local = env["LOCALAPPDATA"] ?? ""
  return platformName() === "macos"
    ? [
        `${repositoryRoot}/tools/visual/.output/browser/chrome-headless-shell/mac_arm-159.0.8154.59/chrome-headless-shell-mac-arm64/chrome-headless-shell`,
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
      ]
    : [
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
        "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
        `${local}/Google/Chrome/Application/chrome.exe`,
      ]
}

/**
 * The Chromium of the visual suite: CHATGPT_MOD_BROWSER, then the reference headless shell on
 * macOS, then an installed Chrome or Edge. Undefined lets Playwright use its own Chromium.
 */
export const sceneBrowser = (env: Readonly<Record<string, string | undefined>> = Bun.env) => {
  const configured = env["CHATGPT_MOD_BROWSER"]
  if (configured !== undefined && configured !== "") return configured
  // Bun.which accepts an absolute path and answers only for an existing executable.
  return candidates(env).find((file) => Bun.which(file) !== null)
}

export interface OpenSceneOptions {
  readonly theme?: SceneTheme
}

export interface OpenedScene {
  readonly id: string
  readonly theme: SceneTheme
  /** Calls a function exported by the scene module in the page and returns its result. */
  readonly act: (action: string, ...args: ReadonlyArray<unknown>) => Promise<unknown>
  /** Screenshot name of this scene and theme, for toHaveScreenshot. */
  readonly screenshot: ReadonlyArray<string>
}

const State = Schema.Struct({ ready: Schema.Boolean, error: Schema.NullOr(Schema.String) })
const STATE =
  "({ ready: globalThis.__scene?.ready === true, error: globalThis.__scene?.error ?? null })"

/** Calls one exported function of the scene with serializable arguments. */
const ACT = `async ([name, args]) => {
  const action = globalThis.__scene.actions[name]
  if (typeof action !== "function") {
    throw new Error("unknown scene action " + name + ", known: " + Object.keys(globalThis.__scene.actions).join(", "))
  }
  return await action(...args)
}`

/**
 * Opens a scene in its frozen theme and waits until its module, the fonts and two frames are
 * done. Fails with the server message on a build error and with the page error on a throw.
 */
export const openScene = async (page: Page, id: string, options: OpenSceneOptions = {}) => {
  const theme = options.theme ?? "dark"
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" })
  const response = await page.goto(`${scenesOrigin}/scenes/${id}?theme=${theme}`)
  if (response === null || !response.ok()) {
    const detail = response === null ? "no response" : await response.text()
    throw new Error(`scene ${id} could not be served: ${detail}`)
  }
  await page.waitForFunction(`(${STATE}).ready || (${STATE}).error !== null`)
  const state = Schema.decodeUnknownSync(State)(await page.evaluate(STATE))
  if (state.error !== null) throw new Error(`scene ${id} failed: ${state.error}`)
  const [folder = "", ...rest] = id.split("/")
  const scene: OpenedScene = {
    id,
    theme,
    act: (action, ...args) => page.evaluate(`(${ACT})(${JSON.stringify([action, args])})`),
    screenshot: [folder, `${rest.join("-")}-${theme}.png`],
  }
  return scene
}
