import { Anchors, definePlugin, mount, Slots } from "@chatgpt-mod/sdk"
import { Sheet, Toaster, useShortcut } from "@chatgpt-mod/ui"
import { Schema } from "effect"
import { useState } from "react"

import { Gallery } from "./gallery.tsx"

const PREVIEW_SHORTCUT = "mod+alt+shift+d"

const Preview = () => {
  const [open, setOpen] = useState(false)
  useShortcut(PREVIEW_SHORTCUT, () => {
    setOpen((current) => !current)
  })
  return (
    <>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Design system"
        description="UI kit chatgpt-mod sur le thème Codex courant (Ctrl+Alt+Maj+D)."
        width={860}
        modal={false}
      >
        {open ? <Gallery /> : null}
      </Sheet>
      <Toaster />
    </>
  )
}

/**
 * Showcase of @chatgpt-mod/ui inside Codex: Ctrl+Alt+Shift+D opens a side sheet with the tokens,
 * icons and components on the current theme. It stays on the overlay anchor until the core offers
 * a panel/window service (docs/specs/ui-kit.md).
 */
export const plugin = definePlugin({
  id: "design-preview",
  name: "Design system preview",
  inject: [Slots],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.App.Overlay, Preview),
})
