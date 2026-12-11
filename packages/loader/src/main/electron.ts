import { dirname } from "node:path"

import { Effect } from "effect"
import {
  app,
  BrowserWindow,
  ipcMain,
  type IpcMainInvokeEvent,
  type Session,
  webContents as allWebContents,
  type WebContents,
} from "electron"

import { type AppPage, PageScriptError } from "./inject.ts"

const APP_ORIGIN = "app://"

const toPage = (contents: WebContents, url: string): AppPage => ({
  url,
  run: (script) =>
    Effect.tryPromise({
      try: (): Promise<unknown> => contents.executeJavaScript(script, true),
      catch: (cause) => new PageScriptError({ url, message: String(cause) }),
    }),
})

/** Calls `handler` each time an app:// page (main or detached window) finishes loading its DOM. */
export const onAppPage = (handler: (page: AppPage) => void) => {
  app.on("web-contents-created", (_event, contents) => {
    contents.on("dom-ready", () => {
      const url = contents.getURL()
      if (url.startsWith(APP_ORIGIN)) handler(toPage(contents, url))
    })
  })
}

export const appDataDir = () => app.getPath("appData")

export const appVersion = () => app.getVersion()

/** Folder of the running ChatGPT.exe: the patched copy's app folder. */
export const appExeDir = () => dirname(app.getPath("exe"))

export const homeDir = () => app.getPath("home")

const registerOn = (session: Session, file: string) => {
  if (session.getPreloadScripts().some((script) => script.filePath === file)) return
  session.registerPreloadScript({ type: "frame", filePath: file })
}

/**
 * Registers the chatgpt-mod preload on every session, including those created later: it runs in
 * the isolated world of each frame before the app's own preload (docs/adr/0010).
 */
export const registerSessionPreload = (file: string) => {
  app.on("session-created", (session) => {
    registerOn(session, file)
  })
}

/** Is this IPC call coming from the top frame of an app:// page? */
const fromAppPage = (event: IpcMainInvokeEvent) => {
  const url = event.senderFrame?.url ?? ""
  return url.startsWith(APP_ORIGIN) && event.senderFrame?.parent === null
}

/** Handles a chatgpt-mod bridge request; calls from other origins or subframes are rejected. */
export const handleBridge = (
  channel: string,
  handler: (payload: unknown, sender: WebContents) => Promise<unknown>,
) => {
  ipcMain.handle(channel, (event, payload: unknown) => {
    if (!fromAppPage(event))
      return Promise.reject(new Error(`${channel}: sender is not an app page`))
    return handler(payload, event.sender)
  })
}

/** Sends a bridge event to every app:// page of every window. */
export const broadcast = (channel: string, payload: unknown) => {
  for (const contents of allWebContents.getAllWebContents()) {
    if (!contents.isDestroyed() && contents.getURL().startsWith(APP_ORIGIN)) {
      contents.send(channel, payload)
    }
  }
}

export interface WindowRequest {
  readonly url: string
  readonly title: string
  readonly width: number
  readonly height: number
}

/**
 * Opens an app window like the one `opener` lives in (same session, preload and isolation),
 * so the page gets the app styles and the loader injects the host and plugins as usual.
 */
/** Preload of the opener page (Electron keeps it but does not type the getter). */
const preloadOf = (opener: WebContents): string | undefined => {
  const getter: unknown = Reflect.get(opener, "getLastWebPreferences")
  if (typeof getter !== "function") return undefined
  const preferences: unknown = Reflect.apply(getter, opener, [])
  const preload: unknown =
    typeof preferences === "object" && preferences !== null
      ? Reflect.get(preferences, "preload")
      : undefined
  return typeof preload === "string" ? preload : undefined
}

export const openWindow = (opener: WebContents, request: WindowRequest) => {
  const preload = preloadOf(opener)
  const window = new BrowserWindow({
    title: request.title,
    width: request.width,
    height: request.height,
    autoHideMenuBar: true,
    webPreferences: {
      session: opener.session,
      ...(preload === undefined ? {} : { preload }),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  window.setMenuBarVisibility(false)
  return { window, loaded: window.loadURL(request.url) }
}
