import { defineSetting, definePlugin, Settings, settingsSection, Slots } from "@chatgpt-mod/sdk"
import { Schema } from "effect"

/** Settings page: a section generated from the plugin's settings, saved in config.json. */
const Greeting = defineSetting("greeting", Schema.String, "Bonjour", {
  label: "Salutation",
  description: "Texte libre, enregistré dans config.json.",
})
const Enabled = defineSetting("enabled", Schema.Boolean, true, { label: "Activé" })
const Tone = defineSetting("tone", Schema.Literals(["formal", "casual"]), "casual", {
  label: "Ton",
  options: [
    { value: "formal", label: "Formel" },
    { value: "casual", label: "Détendu" },
  ],
})

export const plugin = definePlugin({
  id: "example-settings",
  name: "Example: settings",
  inject: [Slots, Settings],
  config: Schema.Struct({}),
  setup: () => settingsSection([Greeting, Enabled, Tone]),
})
