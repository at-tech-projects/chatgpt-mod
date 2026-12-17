import type { Page } from "@playwright/test"
import { Schema } from "effect"

import { repositoryRoot } from "./platform.ts"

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
// The absolute path of this checkout, without the ".." segments of repositoryRoot.
const checkoutRoot = Bun.fileURLToPath(Bun.pathToFileURL(repositoryRoot)).replace(/[\\/]$/u, "")
const visualMain = `${repositoryRoot}/tools/visual/src/main.ts`
// The runner lists the scenes first. Its workers inherit the list and declare the same tests.
const CACHE = "CHATGPT_MOD_SCENE_INDEX"

/** Runs a command of tools/visual and returns what it prints. */
const visual = (command: string, env: Readonly<Record<string, string | undefined>> = Bun.env) => {
  const result = Bun.spawnSync([Bun.argv[0] ?? "bun", visualMain, command], {
    cwd: repositoryRoot,
    env: { ...env },
  })
  if (result.exitCode !== 0)
    throw new Error(`visual ${command} failed: ${result.stderr.toString()}`)
  return result.stdout.toString()
}

/**
 * The scene index, synchronously, so a test file can declare one test per scene. It comes from
 * the same discovery as the server (`bun run tools/visual/src/main.ts scenes`).
 */
export const listScenes = (): ReadonlyArray<SceneInfo> => {
  const json = Bun.env[CACHE] ?? visual("scenes")
  Bun.env[CACHE] = json
  return Schema.decodeSync(Schema.fromJsonString(Index))(json)
}

/**
 * Web server entry of the components project: started once, reused when already listening for
 * this checkout. Playwright reuses a server when its url answers 200 to 403. /checkout answers
 * 409 to a server started from another checkout, so Playwright starts its own on the busy port
 * instead, and that server stops with the path of the other checkout.
 */
export const scenesServer = {
  command: `bun run tools/visual/src/main.ts serve --port ${String(SCENES_PORT)}`,
  cwd: repositoryRoot,
  url: `${scenesOrigin}/checkout?${new URLSearchParams({ root: checkoutRoot }).toString()}`,
  reuseExistingServer: true,
  // The server reports why it cannot start, the other checkout included, on stdout.
  stdout: "pipe",
  timeout: 60_000,
} as const

// The workers of the runner load the configuration without its --project filters: they inherit
// the answer of the runner.
const SELECTED = "CHATGPT_MOD_COMPONENTS_SELECTED"

/**
 * The project names of the command line, read as Playwright reads them: every value after
 * --project up to the next flag, and the one value of each --project=<name>.
 */
const projectFilters = (argv: ReadonlyArray<string>) => {
  const names: Array<string> = []
  let afterProject = false
  for (const arg of argv) {
    if (arg === "--") break
    const flag = arg.length > 1 && arg.startsWith("-")
    if (afterProject && !flag) names.push(arg)
    else {
      afterProject = arg === "--project"
      if (arg.startsWith("--project=")) names.push(arg.slice("--project=".length))
    }
  }
  return names
}

/**
 * False only when every --project filter of the command line names the desktop project, so a
 * desktop run neither starts the scene server nor looks for its Chromium. A pattern or another
 * name keeps them.
 */
export const selectsComponents = (
  argv: ReadonlyArray<string> = Bun.argv,
  env: Record<string, string | undefined> = Bun.env,
) => {
  const inherited = env[SELECTED]
  if (inherited !== undefined) return inherited === "1"
  const projects = projectFilters(argv)
  const selected = projects.length === 0 || projects.some((name) => name !== "desktop")
  env[SELECTED] = selected ? "1" : "0"
  return selected
}

const Browser = Schema.Struct({ executable: Schema.NullOr(Schema.String) })

/**
 * The Chromium of the visual suite, chosen by tools/visual (`main.ts browser`), the only place
 * that knows the candidates: CHATGPT_MOD_BROWSER, then the reference headless shell on macOS,
 * then an installed Chrome or Edge. Undefined lets Playwright use its own Chromium.
 */
export const sceneBrowser = (env: Readonly<Record<string, string | undefined>> = Bun.env) =>
  Schema.decodeSync(Schema.fromJsonString(Browser))(visual("browser", env)).executable ?? undefined

export interface OpenSceneOptions {
  readonly theme?: SceneTheme
  readonly component?: string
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
  const response = await page.goto(
    `${scenesOrigin}/scenes/${id}?theme=${theme}${options.component === undefined ? "" : "&component=" + encodeURIComponent(options.component)}`,
  )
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
