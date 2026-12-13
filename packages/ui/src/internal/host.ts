import { useSyncExternalStore } from "react"

import type { IconGlyph } from "../display/icon.tsx"

/** Props the kit hands to a native button: the kit's own API, children reduced to text. */
export interface NativeButtonProps {
  readonly color: string
  readonly variant: string
  readonly size: string
  readonly pill: boolean
  readonly block: boolean
  readonly uniform: boolean
  readonly selected: boolean
  readonly loading: boolean
  readonly iconSize: string | undefined
  readonly text: string
  /** Remaining DOM props (type, disabled, aria-*, data-*, handlers, ref…). */
  readonly dom: Readonly<Record<string, unknown>>
}

/** One mounted native button, rendered by the host into a container the kit owns. */
export interface NativeButtonIsland {
  readonly render: (props: NativeButtonProps) => void
  readonly unmount: () => void
}

/** A button implementation supplied by the host app (the core), used instead of the kit's. */
export interface NativeButtonHost {
  readonly mount: (container: HTMLElement) => NativeButtonIsland
}

/** Defaults of the host's design system that differ between apps (e.g. pill buttons). */
export interface KitDefaults {
  readonly buttonPill: boolean
}

interface HostState {
  readonly glyphs: Readonly<Record<string, IconGlyph>>
  readonly button: NativeButtonHost | undefined
  readonly defaults: KitDefaults
}

const KIT_DEFAULTS: KitDefaults = { buttonPill: false }

let state: HostState = { glyphs: {}, button: undefined, defaults: KIT_DEFAULTS }
const listeners = new Set<() => void>()

const update = (next: HostState) => {
  state = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Integration points for the host app (the chatgpt-mod core), not for plugins: the core can
 * replace kit icon glyphs by the app's own glyphs and render Button with the app's own
 * component. Each call returns a function that restores the previous state.
 */
export const KitHost = {
  provideIconGlyphs: (glyphs: Readonly<Record<string, IconGlyph>>) => {
    update({ ...state, glyphs: { ...state.glyphs, ...glyphs } })
    return () => {
      const kept = Object.entries(state.glyphs).filter(([name, glyph]) => glyphs[name] !== glyph)
      update({ ...state, glyphs: Object.fromEntries(kept) })
    }
  },
  provideDefaults: (defaults: Partial<KitDefaults>) => {
    const next = { ...state.defaults, ...defaults }
    update({ ...state, defaults: next })
    return () => {
      if (state.defaults === next) update({ ...state, defaults: KIT_DEFAULTS })
    }
  },
  provideNativeButton: (button: NativeButtonHost) => {
    update({ ...state, button })
    return () => {
      if (state.button === button) update({ ...state, button: undefined })
    }
  },
}

export const useIconOverride = (name: string): IconGlyph | undefined =>
  useSyncExternalStore(subscribe, () => state.glyphs[name])

export const useKitDefaults = (): KitDefaults =>
  useSyncExternalStore(subscribe, () => state.defaults)

export const useNativeButton = (): NativeButtonHost | undefined =>
  useSyncExternalStore(subscribe, () => state.button)
