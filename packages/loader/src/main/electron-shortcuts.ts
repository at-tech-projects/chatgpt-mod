import type { ShortcutChord } from "@chatgpt-mod/protocol"
import { app, type Input, type WebContents } from "electron"

/**
 * Window-wide shortcuts (docs/adr/0021). The app runs its own key commands from the main
 * process (before-input-event), before the page sees the key; our listener is registered when
 * the contents are created, so it runs first. A matched key is not delivered to the page.
 */

type Pressed = (contents: WebContents, id: string) => void

const chords = new WeakMap<WebContents, ReadonlyArray<ShortcutChord>>()
const observed = new WeakSet<WebContents>()

const matches = (chord: ShortcutChord, input: Input) =>
  (chord.code === undefined
    ? input.key.toLowerCase() === chord.key.toLowerCase()
    : input.code === chord.code) &&
  input.control === chord.ctrl &&
  input.alt === chord.alt &&
  input.shift === chord.shift &&
  input.meta === chord.meta

export const setShortcuts = (contents: WebContents, shortcuts: ReadonlyArray<ShortcutChord>) => {
  chords.set(contents, shortcuts)
}

const observe = (contents: WebContents, pressed: Pressed) => {
  observed.add(contents)
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.isAutoRepeat) return
    const chord = chords.get(contents)?.find((candidate) => matches(candidate, input))
    if (chord === undefined) return
    event.preventDefault()
    pressed(contents, chord.id)
  })
  // A new document registers its own shortcuts; the previous ones must not swallow keys.
  contents.on("did-navigate", () => {
    chords.delete(contents)
  })
}

export const installShortcutHooks = (pressed: Pressed) => {
  app.on("web-contents-created", (_event, contents) => {
    observe(contents, pressed)
  })
}

/** Whether the shortcuts of this page are seen before the app's key commands. */
export const shortcutsObserved = (contents: WebContents) => observed.has(contents)
