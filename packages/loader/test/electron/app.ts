import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

import { HOST_GLOBAL } from "@chatgpt-mod/protocol"
import { app, BrowserWindow, protocol } from "electron"

import type { start } from "../../src/main/index.ts"

const isLoader = (value: unknown): value is { start: typeof start } =>
  typeof value === "object" &&
  value !== null &&
  "start" in value &&
  typeof value.start === "function"

// Main process of the disposable Electron app built by electron.test.ts.
const root = app.getAppPath()
const loaderFile = join(root, "loader.cjs")
const loader: unknown = createRequire(loaderFile)(loaderFile)
if (!isLoader(loader)) throw new Error("Missing loader.start")
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true } },
])
loader.start({ loaderFile })

// Registration is asynchronous. Wait for every bundle and return the last observation on timeout.
const expected = Number(readFileSync(join(root, "count"), "utf8"))
const script = `new Promise(resolve => {
  let attempts = 0
  function poll() {
    const host = globalThis[${JSON.stringify(HOST_GLOBAL)}]
    const plugins = host?.status() ?? []
    const active = plugins.filter(p => p.state === "active").map(p => p.id).sort()
    if (active.length === ${expected} || ++attempts >= 100) {
      const {bridge, profile} = host?.diagnostics() ?? {}
      resolve({bridge, profile, active, total: plugins.length})
    } else {
      setTimeout(poll, 50)
    }
  }
  poll()
})`

const run = async () => {
  try {
    const html = readFileSync(join(root, "index.html"), "utf8")
    protocol.handle("app", () => new Response(html, { headers: { "Content-Type": "text/html" } }))
    const win = new BrowserWindow({ show: false })
    await win.loadURL("app://-/index.html")
    const result: unknown = await win.webContents.executeJavaScript(script)
    writeFileSync(join(root, "result.json"), JSON.stringify(result))
    app.exit(0)
  } catch (error) {
    writeFileSync(join(root, "error.txt"), String(error))
    app.exit(1)
  }
}
app.once("ready", () => {
  void run()
})
