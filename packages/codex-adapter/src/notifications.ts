import type { Notifications } from "@chatgpt-mod/sdk"
import { toast, Toaster } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { createElement } from "react"
import { createRoot } from "react-dom/client"

/** One toaster per window, owned by the core: plugins only call Notifications or ui's toast. */
export const mountToaster = (doc: Document) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const element = doc.createElement("div")
      element.dataset["chatgptModToaster"] = ""
      doc.body.append(element)
      const root = createRoot(element)
      root.render(createElement(Toaster))
      return { element, root }
    }),
    ({ element, root }) =>
      Effect.sync(() => {
        root.unmount()
        element.remove()
      }),
  )

export const notifications: Notifications["Service"] = {
  show: (notice) =>
    Effect.sync(() => {
      toast.show(notice)
    }),
}
