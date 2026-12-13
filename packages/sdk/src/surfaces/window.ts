import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect } from "effect"
import { useMemo } from "react"

import type { Support } from "../composer/service.ts"
import { useService } from "../react/react-services.tsx"
import { type Loadable, type Readable, useReadable } from "../reactivity/readable.ts"
import type { Panel } from "./panels.ts"

export interface WindowBounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface WindowState {
  readonly focused: boolean
  readonly minimized: boolean
  readonly maximized: boolean
  readonly fullScreen: boolean
  readonly alwaysOnTop: boolean
  readonly bounds: WindowBounds
}

/** What a plugin can ask of a window, and nothing else. */
export type WindowAction =
  | {
      readonly type: "minimize" | "maximize" | "restore" | "toggle-maximize" | "focus" | "close"
    }
  | { readonly type: "set-full-screen" | "set-always-on-top"; readonly value: boolean }
  | { readonly type: "set-bounds"; readonly bounds: Partial<WindowBounds> }

/**
 * Windows of the app, driven by the core (docs/adr/0021). A window is "current" (the one the
 * plugin runs in) or "<plugin>/<panel>" (a panel window the core opened).
 */
export class AppWindow extends Context.Service<
  AppWindow,
  {
    /** State of a window; ready null while that window is not open. */
    readonly state: (window: string) => Readable<Loadable<WindowState | null>>
    readonly control: (window: string, action: WindowAction) => Effect.Effect<Support>
  }
>()("@chatgpt-mod/sdk/AppWindow") {}

const windowKey = (plugin: string, panel: Panel | undefined) =>
  panel === undefined ? "current" : `${plugin}/${panel.id}`

/** Applies an action to the current window, or to one of the plugin's panel windows. */
export const controlWindow = (action: WindowAction, panel?: Panel) =>
  Effect.gen(function* () {
    const windows = yield* AppWindow
    const plugin = yield* PluginContext
    return yield* windows.control(windowKey(plugin.id, panel), action)
  })

const useKey = (panel: Panel | undefined) => windowKey(useService(PluginContext).id, panel)

/** State of the current window, or of one of the plugin's panel windows (null: not open). */
export const useWindowState = (panel?: Panel) => {
  const windows = useService(AppWindow)
  const key = useKey(panel)
  const state = useMemo(() => windows.state(key), [windows, key])
  return useReadable(state)
}

/** Actions on the current window, or on one of the plugin's panel windows. */
export const useWindowControls = (panel?: Panel) => {
  const windows = useService(AppWindow)
  const key = useKey(panel)
  return useMemo(() => {
    const act = (action: WindowAction) => Effect.runPromise(windows.control(key, action))
    return {
      minimize: () => act({ type: "minimize" }),
      maximize: () => act({ type: "maximize" }),
      restore: () => act({ type: "restore" }),
      toggleMaximize: () => act({ type: "toggle-maximize" }),
      focus: () => act({ type: "focus" }),
      close: () => act({ type: "close" }),
      setFullScreen: (value: boolean) => act({ type: "set-full-screen", value }),
      setAlwaysOnTop: (value: boolean) => act({ type: "set-always-on-top", value }),
      setBounds: (bounds: Partial<WindowBounds>) => act({ type: "set-bounds", bounds }),
    }
  }, [windows, key])
}
