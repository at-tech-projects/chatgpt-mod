import {
  Anchors,
  definePlugin,
  defineTab,
  mount,
  Panels,
  registerTab,
  Slots,
  Tabs,
  useTab,
  useTabs,
} from "@chatgpt-mod/sdk"
import { Sheet, useShortcut } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"
import { useState } from "react"

import { Gallery } from "./gallery.tsx"

const PREVIEW_SHORTCUT = "mod+alt+shift+d"

/**
 * The gallery as a tab of the app (docs/adr/0022), opened in full view from its entry in the
 * app's main navigation or with Ctrl+Alt+Shift+D.
 */
const DesignSystemTab = defineTab({
  id: "design-system",
  title: "Design system",
  icon: "palette",
  component: Gallery,
  width: 1100,
  height: 820,
  navigation: { label: "Design system" },
})

/**
 * Ctrl+Alt+Shift+D shows or hides the gallery tab. Where the app has no tab strip (older build,
 * panel window), the gallery opens in a side sheet instead.
 */
const Shortcut = () => {
  const { supported } = useTabs()
  const tab = useTab(DesignSystemTab)
  const [sheet, setSheet] = useState(false)
  useShortcut(PREVIEW_SHORTCUT, () => {
    if (!supported) {
      setSheet((current) => !current)
      return
    }
    if (tab.isActive) {
      void tab.close()
      return
    }
    void tab.open({ fullView: true }).then((support) => {
      setSheet(support._tag === "Unsupported")
      return support
    })
  })
  return (
    <Sheet
      open={sheet}
      onOpenChange={setSheet}
      title="Design system"
      description="UI kit chatgpt-mod sur le thème Codex courant (Ctrl+Alt+Maj+D)."
      width={860}
      modal={false}
    >
      {sheet ? <Gallery /> : null}
    </Sheet>
  )
}

/**
 * Showcase of @chatgpt-mod/ui inside Codex: the tokens, icons and components on the current
 * theme, in a tab of the app. Toasts use the core's toaster.
 */
export const plugin = definePlugin({
  id: "design-preview",
  name: "Design system preview",
  inject: [Slots, Panels, Tabs],
  config: Schema.Struct({}),
  setup: () => Effect.all([registerTab(DesignSystemTab), mount(Anchors.App.Overlay, Shortcut)]),
})
