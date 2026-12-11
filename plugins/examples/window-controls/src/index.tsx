import {
  Anchors,
  AppWindow,
  definePlugin,
  mount,
  Shortcuts,
  Slots,
  useWindowControls,
  useWindowShortcut,
  useWindowState,
} from "@chatgpt-mod/sdk"
import { IconButton } from "@chatgpt-mod/ui"
import { Schema } from "effect"

/** Window controls: keep the window on top from the caption bar or with Ctrl+Alt+T. */
const PinWindow = () => {
  const state = useWindowState()
  const { setAlwaysOnTop } = useWindowControls()
  const pinned = state.status === "ready" && state.value?.alwaysOnTop === true
  const toggle = () => {
    void setAlwaysOnTop(!pinned)
  }
  useWindowShortcut("Mod+Alt+T", toggle, "Garder la fenêtre au premier plan")
  if (state.status !== "ready") return null
  return (
    <IconButton
      icon="pin"
      label={pinned ? "Ne plus garder au premier plan" : "Garder au premier plan"}
      shortcut="mod+alt+t"
      size="sm"
      color={pinned ? "primary" : "secondary"}
      aria-pressed={pinned}
      onClick={toggle}
    />
  )
}

export const plugin = definePlugin({
  id: "example-window-controls",
  name: "Example: window controls",
  inject: [Slots, AppWindow, Shortcuts],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Window.CaptionBar, PinWindow),
})
