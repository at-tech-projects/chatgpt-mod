import { definePlugin, transformPrompt, Composer } from "@chatgpt-mod/sdk"
import { Schema } from "effect"

/** Prompt interception: "::date" in a sent prompt becomes today's local date (YYYY-MM-DD). */
export const expandShortcuts = (text: string, today: string) => text.replaceAll("::date", today)

export const plugin = definePlugin({
  id: "example-prompt-shortcuts",
  name: "Example: prompt shortcuts",
  inject: [Composer],
  config: Schema.Struct({}),
  setup: () =>
    transformPrompt(({ text }) => expandShortcuts(text, new Date().toLocaleDateString("sv-SE"))),
})
