import type { NewChatHandler, NewChatSubmission, Support } from "@chatgpt-mod/sdk"
import { makeNewChatClaimState } from "@chatgpt-mod/shared"
import { Effect, type Scope } from "effect"

import type { DomWatcher } from "../page/dom.ts"
import type { NewChatProfile } from "../profiles.ts"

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

const runHandler = (handler: NewChatHandler) => (submission: NewChatSubmission) =>
  Effect.runPromise(
    Effect.suspend(() => handler(submission)).pipe(
      Effect.tapCause((cause) => Effect.logWarning("[chatgpt-mod] new chat handler failed", cause)),
    ),
  )

const readNewChatDraft = (
  doc: Document,
  screen: NewChatProfile,
  editing: Editing,
  root: HTMLElement,
) => {
  const editor = root.querySelector<HTMLElement>(screen.editor)
  if (editor === null) return null
  const text = editing.read(editor)
  return {
    submission: { text, ...screen.target(root) },
    clear: () => {
      if (editor.isConnected && screen.root(doc) === root && editing.read(editor) === text)
        editing.write(doc, editor, "", "replace")
    },
  }
}

/** Routes the visible composer's submit event to the claim while one is held. */
const emitterWrapper = (
  doc: Document,
  screen: NewChatProfile,
  wrapped: Map<object, Wrapped>,
  captureSend: (root: HTMLElement) => boolean,
) => {
  const wrap = () => {
    const root = screen.root(doc)
    const emitter = root === null ? null : screen.submitEmitter(root)
    const original: unknown = emitter === null ? undefined : Reflect.get(emitter, "emit")
    if (emitter === null || wrapped.has(emitter) || typeof original !== "function") return
    const intercept = function (this: unknown, event: unknown, ...rest: ReadonlyArray<unknown>) {
      const live = event === screen.submitEvent ? screen.root(doc) : null
      if (live === null || screen.submitEmitter(live) !== emitter || !captureSend(live))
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
  const state = makeNewChatClaimState<NewChatSubmission>()
  const wrapped = new Map<object, Wrapped>()
  const captureSend = (root: HTMLElement) =>
    state.send(() => readNewChatDraft(doc, screen, editing, root)) !== null
  const wrap = emitterWrapper(doc, screen, wrapped, captureSend)
  const click = (event: Event) => {
    const root = screen.root(doc)
    const button = isElement(event.target) ? event.target.closest("button") : null
    if (root === null || button === null || !screen.isSendButton(button, root)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    captureSend(root)
  }
  return (handler: NewChatHandler): Effect.Effect<Support, never, Scope.Scope> =>
    Effect.gen(function* () {
      const claim = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const release = state.claim(runHandler(handler))
          if (release === null) return null
          doc.addEventListener("click", click, true)
          wrap()
          return release
        }),
        (release) =>
          Effect.sync(() => {
            if (release === null) return
            release()
            doc.removeEventListener("click", click, true)
            unwrap(wrapped)
          }),
      )
      if (claim === null)
        return { _tag: "Unsupported", reason: "Another plugin holds the new chat" } as const
      yield* watcher.subscribe(wrap)
      return { _tag: "Supported" } as const
    })
}
