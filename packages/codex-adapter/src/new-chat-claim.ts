import type { NewChatHandler, Support } from "@chatgpt-mod/sdk"
import { Effect, type Scope } from "effect"

import type { DomWatcher } from "./dom.ts"
import type { NewChatProfile } from "./profiles.ts"

interface Editing {
  /** Plain text of an editor. */
  readonly read: (editor: HTMLElement) => string
  /** Writes into one editor as the user would. */
  readonly write: (doc: Document, editor: HTMLElement, text: string, mode: "replace") => void
}

interface Wrapped {
  readonly own: PropertyDescriptor | undefined
  readonly intercept: unknown
}

const unwrap = (wrapped: Map<object, Wrapped>) => {
  for (const [emitter, { own, intercept }] of wrapped) {
    if (Reflect.get(emitter, "emit") !== intercept) continue
    if (own === undefined) Reflect.deleteProperty(emitter, "emit")
    else Reflect.defineProperty(emitter, "emit", own)
  }
  wrapped.clear()
}

const isElement = (value: unknown): value is Element =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, "closest") === "function"

/** Sends the draft of `root` to the holder once; the draft is cleared only if it was taken. */
const sender = (doc: Document, screen: NewChatProfile, editing: Editing) => {
  let sending = false
  return (root: HTMLElement, handler: NewChatHandler) => {
    const editor = root.querySelector<HTMLElement>(screen.editor)
    if (editor === null || sending) return
    sending = true
    const submission = { text: editing.read(editor), ...screen.target(root) }
    const handled = handler(submission).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("[chatgpt-mod] new chat handler failed", cause).pipe(Effect.as(false)),
      ),
    )
    void Effect.runPromise(handled)
      .then((taken) => {
        if (taken && editor.isConnected) editing.write(doc, editor, "", "replace")
        return taken
      })
      .finally(() => {
        sending = false
      })
  }
}

/** Replaces `emit` on the visible composer's emitter: its submit event goes to `send`. */
const emitterWrapper = (
  doc: Document,
  screen: NewChatProfile,
  wrapped: Map<object, Wrapped>,
  held: (root: HTMLElement) => boolean,
) => {
  const wrap = () => {
    const root = screen.root(doc)
    const emitter = root === null ? null : screen.submitEmitter(root)
    const original: unknown = emitter === null ? undefined : Reflect.get(emitter, "emit")
    if (emitter === null || wrapped.has(emitter) || typeof original !== "function") return
    const intercept = function (this: unknown, event: unknown, ...rest: ReadonlyArray<unknown>) {
      const live = event === screen.submitEvent ? screen.root(doc) : null
      if (live === null || screen.submitEmitter(live) !== emitter || !held(live))
        return Reflect.apply(original, this, [event, ...rest]) as unknown
      return true
    }
    wrapped.set(emitter, { own: Reflect.getOwnPropertyDescriptor(emitter, "emit"), intercept })
    Reflect.defineProperty(emitter, "emit", {
      value: intercept,
      configurable: true,
      writable: true,
    })
  }
  return wrap
}

/**
 * The send of the new-chat screen, held for one plugin at a time. Keyboard shortcuts go through
 * the editor's event emitter, the send button through its own click handler: both are caught
 * before the app sees them, only on the visible new-chat composer and only while a claim is held.
 */
export const makeNewChatClaim = (
  doc: Document,
  screen: NewChatProfile,
  watcher: DomWatcher,
  editing: Editing,
) => {
  let holder: NewChatHandler | null = null
  const wrapped = new Map<object, Wrapped>()
  const send = sender(doc, screen, editing)
  const held = (root: HTMLElement) => {
    if (holder === null) return false
    send(root, holder)
    return true
  }
  const wrap = emitterWrapper(doc, screen, wrapped, held)
  const click = (event: Event) => {
    const root = holder === null ? null : screen.root(doc)
    const button = isElement(event.target) ? event.target.closest("button") : null
    if (root === null || button === null || !screen.isSendButton(button, root)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    held(root)
  }
  return (handler: NewChatHandler): Effect.Effect<Support, never, Scope.Scope> =>
    Effect.gen(function* () {
      if (holder !== null)
        return { _tag: "Unsupported", reason: "Another plugin holds the new chat" } as const
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          holder = handler
          doc.addEventListener("click", click, true)
          wrap()
        }),
        () =>
          Effect.sync(() => {
            holder = null
            doc.removeEventListener("click", click, true)
            unwrap(wrapped)
          }),
      )
      yield* watcher.subscribe(wrap)
      return { _tag: "Supported" } as const
    })
}
