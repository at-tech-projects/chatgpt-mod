import { Effect } from "effect"

import {
  type AppWindow,
  type ContextMenu,
  type Loadable,
  type MenuContribution,
  type MenuTarget,
  type RegisteredShortcut,
  resolveContextMenu,
  type Shortcuts,
  type Support,
  type WindowAction,
  type WindowState,
  type Writable,
  writable,
} from "../../index.ts"

const NOT_HERE: Support = { _tag: "Unsupported", reason: "native services disabled in this test" }

/** Context menus double: open(...targets) gives the "Mods" entries the core would show. */
export const fakeContextMenu = (enabled: boolean) => {
  const contributions = new Set<MenuContribution>()
  const service: ContextMenu["Service"] = {
    add: (contribution) =>
      enabled
        ? Effect.acquireRelease(
            Effect.sync(() => contributions.add(contribution)),
            () => Effect.sync(() => contributions.delete(contribution)),
          ).pipe(Effect.as({ _tag: "Supported" } as const))
        : Effect.succeed(NOT_HERE),
  }
  const open = (...targets: ReadonlyArray<MenuTarget>) =>
    resolveContextMenu([...contributions], targets)
  return { service, open }
}

const INITIAL: WindowState = {
  focused: true,
  minimized: false,
  maximized: false,
  fullScreen: false,
  alwaysOnTop: false,
  bounds: { x: 0, y: 0, width: 1280, height: 800 },
}

const apply = (state: WindowState, action: WindowAction): WindowState => {
  switch (action.type) {
    case "minimize":
      return { ...state, minimized: true, focused: false }
    case "maximize":
      return { ...state, maximized: true }
    case "restore":
      return { ...state, minimized: false, maximized: false, fullScreen: false }
    case "toggle-maximize":
      return { ...state, maximized: !state.maximized }
    case "focus":
      return { ...state, focused: true, minimized: false }
    case "close":
      return state
    case "set-full-screen":
      return { ...state, fullScreen: action.value }
    case "set-always-on-top":
      return { ...state, alwaysOnTop: action.value }
    case "set-bounds":
      return { ...state, bounds: { ...state.bounds, ...action.bounds } }
  }
}

/**
 * Windows double: "current" starts focused and restored; panel windows are not open until the
 * test sets their state. Actions are recorded and applied.
 */
export const fakeAppWindow = (enabled: boolean) => {
  const states = new Map<string, Writable<Loadable<WindowState | null>>>()
  const actions: Array<{ readonly window: string; readonly action: WindowAction }> = []
  const state = (window: string) => {
    const known = states.get(window)
    if (known !== undefined) return known
    const initial: Loadable<WindowState | null> = enabled
      ? { status: "ready", value: window === "current" ? INITIAL : null }
      : { status: "unsupported", reason: NOT_HERE.reason }
    const created = writable<Loadable<WindowState | null>>(initial)
    states.set(window, created)
    return created
  }
  const service: AppWindow["Service"] = {
    state,
    control: (window, action) =>
      Effect.sync((): Support => {
        if (!enabled) return NOT_HERE
        actions.push({ window, action })
        const current = state(window).get()
        if (current.status !== "ready" || current.value === null) {
          return { _tag: "Unsupported", reason: `window ${window} is not open` }
        }
        state(window).set({ status: "ready", value: apply(current.value, action) })
        return { _tag: "Supported" }
      }),
  }
  return { service, state, actions }
}

const normalize = (keys: string) =>
  keys
    .split("+")
    .map((part) => part.trim().toLowerCase())
    .join("+")

/** Shortcuts double: press(keys) runs the shortcut registered with the same keys. */
export const fakeShortcuts = (enabled: boolean) => {
  const registered = new Set<RegisteredShortcut>()
  const service: Shortcuts["Service"] = {
    register: (shortcut) => {
      if (!enabled) return Effect.succeed(NOT_HERE)
      const taken = [...registered].some(
        (other) => normalize(other.keys) === normalize(shortcut.keys),
      )
      if (taken) return Effect.succeed<Support>({ _tag: "Unsupported", reason: "already used" })
      return Effect.acquireRelease(
        Effect.sync(() => registered.add(shortcut)),
        () => Effect.sync(() => registered.delete(shortcut)),
      ).pipe(Effect.as({ _tag: "Supported" } as const))
    },
  }
  /** Presses the shortcut; false when none is registered with these keys. */
  const press = (keys: string) => {
    const shortcut = [...registered].find((other) => normalize(other.keys) === normalize(keys))
    shortcut?.press()
    return shortcut !== undefined
  }
  return { service, press, registered: () => [...registered].map((shortcut) => shortcut.keys) }
}
