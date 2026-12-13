import { mock } from "bun:test"
import { EventEmitter } from "node:events"
import { mkdir, mkdtemp, readFile, realpath, rmdir, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { BridgeChannels, type WorktreeReply, type WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { type AppPage, injectInto } from "../../src/main/inject.ts"

type Handler = (event: unknown, payload: unknown) => Promise<unknown>
const handlers = new Map<string, Handler>()
// Electron delivers positional arguments to app and WebContents listeners.
// oxlint-disable-next-line unicorn/prefer-event-target
const events = () => new EventEmitter()
const app = events()
const windowState = { isFocused: () => true, isDestroyed: () => false }
export const ask = mock(
  (_parent: unknown, _options: { detail: string; defaultId: number; cancelId: number }) =>
    Promise.resolve({ response: 0 }),
)
await mock.module("electron", () => ({
  app,
  ipcMain: { handle: (name: string, handler: Handler) => handlers.set(name, handler) },
  BrowserWindow: { fromWebContents: () => windowState },
  dialog: { showMessageBox: ask },
  Menu: {},
  MenuItem: {},
  nativeImage: {},
  webContents: {},
}))
const { installBridge } = await import("../../src/main/bridge.ts")
const { onAppPage } = await import("../../src/main/electron/bridge.ts")

export const top = { url: "app://-/index.html", parent: null }
export const openWindow = () => {
  const scripts: string[] = []
  const sender = Object.assign(events(), {
    ...windowState,
    getURL: () => top.url,
    executeJavaScript: (script: string) => Promise.resolve(scripts.push(script)),
  })
  const pages: AppPage[] = []
  app.removeAllListeners()
  onAppPage((loaded) => {
    pages.push(loaded)
  })
  app.emit("web-contents-created", {}, sender)
  sender.emit("dom-ready")
  const page = pages[0]
  const access = handlers.get(BridgeChannels.worktreeAccess)
  if (!access) throw new Error("Missing access bridge")
  const handler = handlers.get(BridgeChannels.worktree)
  if (page === undefined || handler === undefined) throw new Error("Missing worktree bridge")
  return {
    page,
    scripts,
    access: (payload: unknown) => access({ sender, senderFrame: top }, payload),
    navigate: () => sender.emit("did-navigate"),
    send: (payload: unknown, senderFrame: unknown = top) =>
      handler({ sender, senderFrame }, payload),
  }
}

export const fixture = async (
  respond: (request: WorktreeRequest) => Effect.Effect<WorktreeReply>,
) => {
  const pluginsDir = await realpath(await mkdtemp(join(tmpdir(), "bridge-worktree-")))
  const configFile = join(pluginsDir, "config.json")
  const hostFile = join(pluginsDir, "renderer-host.js")
  const plugin = join(pluginsDir, "demo")
  const manifest = join(plugin, "plugin.json")
  const bundle = join(plugin, "renderer.js")
  // The mapped path deliberately does not exist. Only the injected backend can answer.
  const root = join(pluginsDir, "private-repository")
  const config = { worktreeProjects: { project: root } }
  const configure = (value: unknown) => writeFile(configFile, JSON.stringify(value))
  await mkdir(plugin)
  await writeFile(hostFile, "")
  await writeFile(manifest, JSON.stringify({ id: "demo", name: "Demo", version: "1", protocol: 1 }))
  await writeFile(bundle, "")
  await configure(config)
  const calls: Array<{ root: string; request: WorktreeRequest }> = []
  installBridge(configFile, Effect.runPromise, undefined, (path, request) => {
    calls.push({ root: path, request })
    return respond(request)
  })
  const load = async () => {
    const window = openWindow()
    await Effect.runPromise(
      injectInto(window.page, { appVersion: "test", pluginsDir, hostFile, configFile }),
    )
    return window
  }
  return {
    ...(await load()),
    load,
    root,
    calls,
    config,
    configure,
    readConfig: async (): Promise<unknown> => JSON.parse(await readFile(configFile, "utf8")),
    async [Symbol.asyncDispose]() {
      await Promise.all([configFile, hostFile, manifest, bundle].map((file) => unlink(file)))
      await rmdir(plugin)
      await rmdir(pluginsDir)
    },
  }
}
