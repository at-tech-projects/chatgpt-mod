import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect } from "effect"
import type { Scope } from "effect"
import { type ComponentType, useCallback } from "react"

import type { Support } from "../composer/service.ts"
import { useService } from "../react/react-services.tsx"
import { type Readable, useReadable } from "../reactivity/readable.ts"
import { type AnchorProps, bindComponent, type Owner } from "./slots.tsx"

/** React content a plugin can show in a side panel, in its own window or in a tab (see tabs.ts). */
export interface Panel {
  /** Lowercase kebab-case, unique within the plugin. */
  readonly id: string
  readonly title: string
  readonly component: ComponentType
  /** Kit icon name (`IconName` of @chatgpt-mod/ui), shown where the app shows one (tabs). */
  readonly icon?: string
  /** Preferred window size. */
  readonly width?: number
  readonly height?: number
}

/**
 * "side": docked over the right of the window; "window": a separate app window; "tab": a tab of
 * the app's own tab strip, next to its changes, browser and file tabs (docs/adr/0022).
 */
export type PanelPlacement = "side" | "window" | "tab"

export const definePanel = (panel: Panel): Panel => panel

export interface RegisteredPanel {
  readonly owner: Owner
  readonly id: string
  readonly title: string
  readonly component: ComponentType<AnchorProps>
  readonly icon?: string
  readonly width?: number
  readonly height?: number
}

export class Panels extends Context.Service<
  Panels,
  {
    readonly register: (panel: RegisteredPanel) => Effect.Effect<void, never, Scope.Scope>
    readonly open: (
      plugin: string,
      panel: string,
      placement: PanelPlacement,
    ) => Effect.Effect<Support>
    readonly close: (plugin: string, panel: string) => Effect.Effect<void>
    /** "<plugin>/<panel>" keys of the side panels open in this window. */
    readonly opened: Readable<ReadonlyArray<string>>
  }
>()("@chatgpt-mod/sdk/Panels") {}

/** Makes `panel` openable until the plugin stops (inject `Panels`). */
export const registerPanel = (panel: Panel) =>
  Effect.gen(function* () {
    const panels = yield* Panels
    const bound = yield* bindComponent(panel.component)
    yield* panels.register({ ...panel, owner: bound.owner, component: bound.component })
  })

/** Opens or closes one of the plugin's registered panels from a component. */
export const usePanel = (panel: Panel) => {
  const panels = useService(Panels)
  const plugin = useService(PluginContext).id
  const opened = useReadable(panels.opened)
  const open = useCallback(
    (placement: PanelPlacement = "side") =>
      Effect.runPromise(panels.open(plugin, panel.id, placement)),
    [panels, plugin, panel.id],
  )
  const close = useCallback(
    () => Effect.runPromise(panels.close(plugin, panel.id)),
    [panels, plugin, panel.id],
  )
  return { open, close, isOpen: opened.includes(`${plugin}/${panel.id}`) }
}
