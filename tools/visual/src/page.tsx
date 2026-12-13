import { Gallery, GALLERY_TAB_IDS } from "@chatgpt-mod/preview/gallery"
import { Toaster } from "@chatgpt-mod/ui"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

/** Gallery entry. The common page shell applies the frozen theme and signals readiness. */
const params = new URLSearchParams(location.search)
const tab = GALLERY_TAB_IDS.find((id) => id === params.get("tab")) ?? "tokens"

const container = document.querySelector("#root")
if (container !== null) {
  const root = createRoot(container)
  flushSync(() => {
    root.render(
      <>
        <Gallery initialTab={tab} />
        <Toaster />
      </>,
    )
  })
}
