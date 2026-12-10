import { useEffect, useRef } from "react"

interface Chord {
  readonly key: string
  readonly ctrl: boolean
  readonly alt: boolean
  readonly shift: boolean
}

/** Parses "mod+shift+f" ("mod" is Ctrl on Windows). */
const parseShortcut = (shortcut: string): Chord => {
  const parts = shortcut.toLowerCase().split("+")
  return {
    key: parts.at(-1) ?? "",
    ctrl: parts.includes("mod") || parts.includes("ctrl"),
    alt: parts.includes("alt"),
    shift: parts.includes("shift"),
  }
}

const matches = (chord: Chord, event: KeyboardEvent) =>
  event.key.toLowerCase() === chord.key &&
  event.ctrlKey === chord.ctrl &&
  event.altKey === chord.alt &&
  event.shiftKey === chord.shift

/** Calls `handler` when the shortcut is pressed anywhere in the window. */
export const useShortcut = (shortcut: string, handler: () => void) => {
  const latest = useRef(handler)
  latest.current = handler
  useEffect(() => {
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
