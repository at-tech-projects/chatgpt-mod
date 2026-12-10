import { Effect } from "effect"
import { app, type WebContents } from "electron"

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
