import {
  Anchors,
  definePanel,
  definePlugin,
  mount,
  Panels,
  registerPanel,
  Slots,
  usePanel,
} from "@chatgpt-mod/sdk"
import { IconButton, Sheet, useShortcut } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"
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
    </>
  )
}

/** The gallery in its own app window (core Panels service), from the title bar. */
const DesignSystemPanel = definePanel({
  id: "design-system",
  title: "Design system",
  component: Gallery,
  width: 1100,
  height: 820,
})

const OpenWindow = () => {
  const panel = usePanel(DesignSystemPanel)
  return (
    <IconButton
      icon="external"
      label="Design system (fenêtre)"
      size="sm"
      onClick={() => void panel.open("window")}
    />
  )
}

/**
 * Showcase of @chatgpt-mod/ui inside Codex: Ctrl+Alt+Shift+D opens a side sheet with the tokens,
 * icons and components on the current theme; the title bar button opens the same gallery in its
 * own window. Toasts use the core's toaster.
 */
export const plugin = definePlugin({
  id: "design-preview",
  name: "Design system preview",
  inject: [Slots, Panels],
  config: Schema.Struct({}),
  setup: () =>
    Effect.all([
      mount(Anchors.App.Overlay, Preview),
      registerPanel(DesignSystemPanel),
      mount(Anchors.Window.TitleBar, OpenWindow),
    ]),
})

