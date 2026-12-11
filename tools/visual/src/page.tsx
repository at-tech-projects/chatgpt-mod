import { Gallery, GALLERY_TAB_IDS } from "@chatgpt-mod/preview/gallery"
import { Toaster } from "@chatgpt-mod/ui"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

/**
 * Browser entry of the visual suite: the preview gallery on one tab, in one theme of the frozen
 * Codex fixture (?tab=buttons&theme=dark). Sets window.__visualReady once fonts are loaded and
 * two frames are painted.
 */
const params = new URLSearchParams(location.search)
const tab = GALLERY_TAB_IDS.find((id) => id === params.get("tab")) ?? "tokens"
document.documentElement.dataset["visualTheme"] = params.get("theme") === "light" ? "light" : "dark"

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

const frame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })

await document.fonts.ready
await frame()
await frame()
Reflect.set(globalThis, "__visualReady", true)
