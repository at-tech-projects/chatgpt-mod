import { act } from "react"
import { createRoot } from "react-dom/client"

import type { ConversationSnapshot } from "../../chat/conversation.ts"
import type { Readable } from "../../reactivity/readable.ts"
import { makeSessionSurfaceService } from "../../sessions/surfaces.tsx"

/** A single synthetic target, driven by testCore.showChat and the availability switch. */
export const fakeSessionSurfaces = (
  root: HTMLElement,
  conversation: Readable<ConversationSnapshot>,
  supported: boolean,
) => {
  let available = true
  let view: HTMLElement | null = null
  const { service, refresh } = makeSessionSurfaceService(
    "agent",
    conversation,
    supported
      ? {
          resolve: () => (available ? root : null),
          mount: (target, content) => {
            const element = document.createElement("section")
            target.append(element)
            view = element
            const reactRoot = createRoot(element)
            reactRoot.render(content)
            return {
              intact: () => element.parentElement === target,
              dispose: () => {
                reactRoot.unmount()
                element.remove()
                view = null
              },
            }
          },
        }
      : null,
  )
  const handle = {
    view: () => view,
    setAvailable: (next: boolean) => {
      act(() => {
        available = next
        refresh()
      })
    },
  }
  return { service, handle }
}
