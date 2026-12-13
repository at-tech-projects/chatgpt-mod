import {
  type ConversationSnapshot,
  makeSessionSurfaceService,
  type Readable,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import type { ReactNode } from "react"
import { createRoot } from "react-dom/client"

import { addStyle, type DomWatcher } from "../page/dom.ts"
import { notifications } from "../page/notifications.ts"
import type { BuildProfile } from "../profiles.ts"

const MASK = "data-chatgpt-mod-native-surface"
const HOST = '[data-chatgpt-mod-surface="agent"]'
const ACTIONS = ["click", "keydown", "keypress", "keyup", "beforeinput", "submit"]

const block = (event: Event) => {
  event.preventDefault()
  event.stopImmediatePropagation()
}

const contain = (event: Event) => {
  event.stopPropagation()
}

const unmask = (element: Element) => {
  if (element.getAttribute(MASK) === "added-inert") element.removeAttribute("inert")
  element.removeAttribute(MASK)
}

/** Recycled subtrees can copy our markup, but never the React root or its listeners. */
const clearCopies = (doc: Document) => {
  for (const copy of doc.querySelectorAll(HOST)) copy.remove()
  for (const copy of doc.querySelectorAll(`[${MASK}]`)) unmask(copy)
}

/** Keep the app's React tree and draft in place. Inert also covers controls added later. */
const suspendNative = (native: HTMLElement) => {
  const inert = native.hasAttribute("inert")
  native.setAttribute(MASK, inert ? "" : "added-inert")
  if (!inert) native.setAttribute("inert", "")
  for (const action of ACTIONS) native.addEventListener(action, block, true)
  return () => {
    for (const action of ACTIONS) native.removeEventListener(action, block, true)
    native.removeAttribute(MASK)
    if (!inert) native.removeAttribute("inert")
  }
}

const restoreFocus = (native: HTMLElement, focused: Element | null, editor: HTMLElement | null) => {
  const doc = native.ownerDocument
  // React cleanup may already have moved focus outside the surface.
  if (doc.activeElement !== doc.body) return
  if (focused instanceof HTMLElement && focused !== doc.body && doc.contains(focused)) {
    focused.focus({ preventScroll: true })
  } else if (editor !== null && native.contains(editor)) {
    // The toolbar button that opened the surface may have unmounted itself.
    editor.focus({ preventScroll: true })
  }
}

const mountAgent = (
  native: HTMLElement,
  content: ReactNode,
  editor: HTMLElement | null,
  stillCurrent: () => boolean,
) => {
  const doc = native.ownerDocument
  const focused = doc.activeElement
  const host = doc.createElement("section")
  host.dataset["chatgptModSurface"] = "agent"
  host.setAttribute("aria-label", "Agent")
  host.tabIndex = -1
  native.before(host)
  // Recheck identity before the next observer frame. React handles valid events at this root.
  const guard = (event: Event) => {
    if (!stillCurrent()) block(event)
  }
  for (const action of ACTIONS) host.addEventListener(action, guard, true)
  const root = createRoot(host)
  for (const action of ACTIONS) host.addEventListener(action, contain)
  const restore = suspendNative(native)
  if (native.contains(focused)) host.focus({ preventScroll: true })
  root.render(content)
  return {
    intact: () =>
      host.nextSibling === native &&
      native.hasAttribute(MASK) &&
      native.hasAttribute("inert") &&
      doc.querySelectorAll(HOST).length === 1,
    dispose: () => {
      const hadFocus = host.contains(doc.activeElement)
      try {
        root.unmount()
      } finally {
        for (const action of ACTIONS) {
          host.removeEventListener(action, guard, true)
          host.removeEventListener(action, contain)
        }
        host.remove()
        restore()
        clearCopies(doc)
        if (hadFocus && stillCurrent()) restoreFocus(native, focused, editor)
      }
    },
  }
}

/** A fallback profile is not evidence that a native surface may safely be replaced. */
export const makeSessionSurfaces = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  conversation: Readable<ConversationSnapshot>,
  exact: boolean,
) =>
  Effect.gen(function* () {
    const resolve = exact ? profile.sessionSurfaces.agent : undefined
    const { service, refresh } = makeSessionSurfaceService(
      "agent",
      conversation,
      resolve === undefined
        ? null
        : {
            resolve: (chatId) => resolve(doc, chatId),
            onFailure: notifications.show({
              tone: "warning",
              title: "Erreur de la vue du plugin",
              description: "Le compositeur natif a été rétabli.",
            }),
            mount: (target, content) => {
              const { chatId } = conversation.get()
              return mountAgent(
                target,
                content,
                target.querySelector<HTMLElement>(profile.composer.editor),
                () =>
                  chatId !== null &&
                  chatId === conversation.get().chatId &&
                  resolve(doc, chatId) === target,
              )
            },
          },
    )
    if (resolve !== undefined) {
      yield* addStyle(doc, `[${MASK}] { display: none !important; }`)
      yield* watcher.subscribe(refresh)
    }
    return service
  })
