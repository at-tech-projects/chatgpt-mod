import type { RegisteredShortcut, Shortcuts, Support } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { CoreBridge } from "../traffic/channel.ts"

/** A key chord as the main process matches it (protocol ShortcutChord without the id). */
interface Chord {
  readonly key: string
  readonly code?: string
  readonly ctrl: boolean
  readonly alt: boolean
  readonly shift: boolean
  readonly meta: boolean
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  space: " ",
  esc: "Escape",
  escape: "Escape",
  enter: "Enter",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
}

/** "Mod+Shift+K": "Mod" is Ctrl on Windows and Linux, Cmd (Meta) on macOS. */
const parseShortcut = (keys: string, mac: boolean): Chord | null => {
  const parts = keys.split("+").map((part) => part.trim().toLowerCase())
  const key = parts.pop() ?? ""
  const known = new Set(["mod", "ctrl", "control", "alt", "option", "shift", "meta", "cmd", "win"])
  if (key === "" || parts.some((part) => !known.has(part))) return null
  const has = (...names: ReadonlyArray<string>) => names.some((name) => parts.includes(name))
  const mod = has("mod")
  const letter = /^[a-z]$/u.test(key)
  const digit = /^[0-9]$/u.test(key)
  const code = letter ? `Key${key.toUpperCase()}` : digit ? `Digit${key}` : undefined
  return {
    key: KEY_NAMES[key] ?? key,
    ...(code === undefined ? {} : { code }),
    ctrl: has("ctrl", "control") || (mod && !mac),
    alt: has("alt", "option"),
    shift: has("shift"),
    meta: has("meta", "cmd", "win") || (mod && mac),
  }
}

const signature = (chord: Chord) =>
  [chord.ctrl, chord.alt, chord.shift, chord.meta, chord.code ?? chord.key.toLowerCase()].join(":")

const pressed = (chord: Chord, event: KeyboardEvent) =>
  (chord.code === undefined
    ? event.key.toLowerCase() === chord.key.toLowerCase()
    : event.code === chord.code) &&
  event.ctrlKey === chord.ctrl &&
  event.altKey === chord.alt &&
  event.shiftKey === chord.shift &&
  event.metaKey === chord.meta

interface Entry {
  readonly chord: Chord
  readonly shortcut: RegisteredShortcut
}

type Entries = Map<string, Entry>

const idOf = (payload: unknown) => {
  const id: unknown =
    typeof payload === "object" && payload !== null ? Reflect.get(payload, "id") : null
  return typeof id === "string" ? id : null
}

/** Key presses: from the main process, or from the page when it cannot deliver them. */
const listen = (
  view: Window,
  bridge: CoreBridge | undefined,
  entries: Entries,
  inPage: () => boolean,
) => {
  const onKey = (event: KeyboardEvent) => {
    if (!inPage() || event.repeat) return
    const entry = [...entries.values()].find((candidate) => pressed(candidate.chord, event))
    if (entry === undefined) return
    event.preventDefault()
    entry.shortcut.press()
  }
  return Effect.acquireRelease(
    Effect.sync(() => {
      view.addEventListener("keydown", onKey, true)
      return bridge?.on(bridge.channels.shortcutPressed, (payload) => {
        const id = idOf(payload)
        if (id !== null) entries.get(id)?.shortcut.press()
      })
    }),
    (off) =>
      Effect.sync(() => {
        view.removeEventListener("keydown", onKey, true)
        off?.()
      }),
  )
}

const unsupported = (reason: string) => Effect.succeed<Support>({ _tag: "Unsupported", reason })

const makeRegister =
  (entries: Entries, mac: boolean, sync: () => void): Shortcuts["Service"]["register"] =>
  (shortcut) => {
    const chord = parseShortcut(shortcut.keys, mac)
    if (chord === null) return unsupported(`cannot read "${shortcut.keys}"`)
    const taken = [...entries.values()].find((entry) => signature(entry.chord) === signature(chord))
    if (taken !== undefined) {
      return unsupported(`${shortcut.keys} is already used by ${taken.shortcut.owner.id}`)
    }
    const id = `${shortcut.owner.id}:${crypto.randomUUID()}`
    return Effect.acquireRelease(
      Effect.sync(() => {
        entries.set(id, { chord, shortcut })
        sync()
      }),
      () =>
        Effect.sync(() => {
          entries.delete(id)
          sync()
        }),
    ).pipe(Effect.as({ _tag: "Supported" } as const))
  }

/**
 * Window-wide shortcuts (docs/adr/0021): matched by the main process before the app's own key
 * commands; without the preload (or with an older loader), by a capture listener of the page.
 */
export const makeShortcuts = (view: Window, bridge: CoreBridge | undefined) =>
  Effect.gen(function* () {
    const entries: Entries = new Map()
    const mac = /Mac|iPhone|iPad/u.test(view.navigator.userAgent)
    const runFork = Effect.runForkWith(yield* Effect.context())
    let inPage = bridge === undefined
    const sync = () => {
      if (bridge === undefined || inPage) return
      const shortcuts = [...entries].map(([id, entry]) => Object.assign({ id }, entry.chord))
      runFork(
        Effect.tryPromise(() => bridge.invoke(bridge.channels.shortcutsSet, { shortcuts })).pipe(
          Effect.catch(() =>
            Effect.sync(() => {
              inPage = true
            }),
          ),
        ),
      )
    }
    yield* listen(view, bridge, entries, () => inPage)
    return { register: makeRegister(entries, mac, sync) } satisfies Shortcuts["Service"]
  })
