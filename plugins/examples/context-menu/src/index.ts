import { Composer, ContextMenu, contextMenu, definePlugin } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

const quote = (text: string) => `${text.replaceAll(/^/gmu, "> ")}\n\n`

/** Context menus: quote a message or a selection in the composer, chat details in a submenu. */
export const plugin = definePlugin({
  id: "example-context-menu",
  name: "Example: context menu",
  inject: [ContextMenu, Composer],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      const composer = yield* Composer
      yield* contextMenu.add({
        target: "selection",
        label: "Citer la sélection",
        icon: "chat",
        when: ({ target }) => !target.editable,
        onSelect: ({ target }) => composer.insert(quote(target.text)),
      })
      yield* contextMenu.add({
        target: "message",
        label: "Citer dans le composer",
        icon: "chat",
        when: ({ targets }) => !targets.some((other) => other.kind === "selection"),
        onSelect: ({ target }) => composer.insert(quote(target.text)),
      })
      yield* contextMenu.add({
        target: "chat",
        label: "Insérer dans le composer",
        icon: "compose",
        submenu: [
          {
            label: ({ target }) => `Titre : ${target.title ?? "sans titre"}`,
            onSelect: ({ target }) => composer.insert(target.title ?? ""),
          },
          "separator",
          { label: "Identifiant", onSelect: ({ target }) => composer.insert(target.chatId) },
        ],
      })
    }),
})
