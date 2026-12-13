import { useEffect, useRef } from "react"

interface Chord {
  readonly key: string
  readonly ctrl: boolean
  readonly alt: boolean
  readonly shift: boolean
  readonly meta: boolean
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/u.test(navigator.userAgent)

/** Parses "mod+shift+f": "mod" is Ctrl on Windows and Linux, Cmd on macOS. */
const parseShortcut = (shortcut: string): Chord => {
  const parts = shortcut.toLowerCase().split("+")
  const mod = parts.includes("mod")
  return {
    key: parts.at(-1) ?? "",
    ctrl: parts.includes("ctrl") || (mod && !isMac()),
    alt: parts.includes("alt"),
    shift: parts.includes("shift"),
    meta: parts.includes("meta") || (mod && isMac()),
  }
}

const matches = (chord: Chord, event: KeyboardEvent) =>
  event.key.toLowerCase() === chord.key &&
  event.ctrlKey === chord.ctrl &&
  event.altKey === chord.alt &&
  event.shiftKey === chord.shift &&
  event.metaKey === chord.meta

const KEY_LABELS: Readonly<Record<string, string>> = {
  escape: "Esc",
  enter: "Enter",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  backspace: "⌫",
  space: "Space",
  tab: "Tab",
  ",": ",",
}

/** Key caps for a shortcut as the user sees them: "mod+shift+f" → ["Ctrl", "Shift", "F"]. */
export const shortcutKeys = (shortcut: string) => {
  const chord = parseShortcut(shortcut)
  const mac = isMac()
  const keys: Array<string> = []
  if (chord.ctrl) keys.push(mac ? "⌃" : "Ctrl")
  if (chord.alt) keys.push(mac ? "⌥" : "Alt")
  if (chord.shift) keys.push(mac ? "⇧" : "Shift")
  if (chord.meta) keys.push(mac ? "⌘" : "Win")
  keys.push(KEY_LABELS[chord.key] ?? chord.key.toUpperCase())
  return keys
}

/** Calls `handler` when the shortcut is pressed anywhere in the window ("" disables it). */
export const useShortcut = (shortcut: string, handler: () => void) => {
  const latest = useRef(handler)
  latest.current = handler
  useEffect(() => {
    if (shortcut === "") return
    const chord = parseShortcut(shortcut)
    const onKey = (event: KeyboardEvent) => {
      if (!matches(chord, event)) return
      event.preventDefault()
      latest.current()
    }
    window.addEventListener("keydown", onKey, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
    }
  }, [shortcut])
}
