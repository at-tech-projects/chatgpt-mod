import { PluginContext } from "@chatgpt-mod/runtime"
import { Cause, Context, Effect } from "effect"
import type { Scope } from "effect"
import { useEffect, useRef } from "react"

import type { Support } from "../composer/service.ts"
import { useService } from "../react/react-services.tsx"
import { useScoped } from "../react/scoped.ts"
import type { Owner } from "./slots.tsx"

/**
 * A shortcut of the whole window: "Mod+Shift+K" ("Mod" is Ctrl on Windows, Cmd on macOS; then
 * Ctrl, Alt, Shift, Meta and one key). It wins over the app's own commands in this window.
 */
export interface WindowShortcut {
  readonly keys: string
  /** What it does, for diagnostics and help screens. */
  readonly description?: string
  readonly onPress: () => void | Effect.Effect<unknown>
}

export interface RegisteredShortcut {
  readonly owner: Owner
  readonly keys: string
  readonly description: string
  readonly press: () => void
}

/** Window-wide keyboard shortcuts, delivered by the core (docs/adr/0021). */
export class Shortcuts extends Context.Service<
  Shortcuts,
  {
    /** Active until the scope closes; Unsupported for unreadable keys or keys already taken. */
    readonly register: (shortcut: RegisteredShortcut) => Effect.Effect<Support, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/Shortcuts") {}

const pressWith = (owner: Owner, onPress: WindowShortcut["onPress"]) => () => {
  const result = onPress()
  if (!Effect.isEffect(result)) return
  Effect.runFork(
    result.pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning(`[chatgpt-mod] shortcut of ${owner.id} failed`, Cause.pretty(cause)),
      ),
    ),
  )
}

/** Registers a window-wide shortcut until the plugin stops (inject Shortcuts). */
export const addShortcut = (shortcut: WindowShortcut) =>
  Effect.gen(function* () {
    const shortcuts = yield* Shortcuts
    const plugin = yield* PluginContext
    const owner = { id: plugin.id, name: plugin.name }
    return yield* shortcuts.register({
      owner,
      keys: shortcut.keys,
      description: shortcut.description ?? "",
      press: pressWith(owner, shortcut.onPress),
    })
  })

/** A window-wide shortcut while the component is mounted ("" or null disables it). */
export const useWindowShortcut = (keys: string | null, onPress: () => void, description = "") => {
  const shortcuts = useService(Shortcuts)
  const plugin = useService(PluginContext)
  const latest = useRef(onPress)
  useEffect(() => {
    latest.current = onPress
  })
  useScoped(
    () =>
      keys === null || keys === ""
        ? null
        : shortcuts.register({
            owner: { id: plugin.id, name: plugin.name },
            keys,
            description,
            press: () => {
              latest.current()
            },
          }),
    [shortcuts, plugin, keys, description],
  )
}
