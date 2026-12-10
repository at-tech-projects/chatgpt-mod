import { Anchors, definePlugin, mount, Slots } from "@chatgpt-mod/sdk"
import { colorTokens, cssVar, useShortcut } from "@chatgpt-mod/ui"
import { Schema } from "effect"
import { useState } from "react"

import { Gallery } from "./gallery.tsx"

const Preview = () => {
  const [open, setOpen] = useState(false)
  useShortcut("mod+alt+shift+d", () => {
    setOpen((current) => !current)
  })
  if (!open) return null
  return (
    <aside
      aria-label="Design system preview"
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        maxHeight: "70vh",
        overflow: "auto",
        padding: 16,
        borderRadius: 16,
        background: cssVar(colorTokens.surfaceElevated, "Canvas"),
        color: cssVar(colorTokens.text, "CanvasText"),
        border: `1px solid ${cssVar(colorTokens.border)}`,
      }}
    >
      <Gallery />
    </aside>
  )
}

/**
 * Skeleton of the design-system preview: Ctrl+Alt+Shift+D toggles a panel listing the UI kit.
 * The UI kit work decides whether it stays an overlay or gets its own window (docs/specs/ui-kit.md).
 */
export const plugin = definePlugin({
  id: "design-preview",
  name: "Design system preview",
  inject: [Slots],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.App.Overlay, Preview),
})
