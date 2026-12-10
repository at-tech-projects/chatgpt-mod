import { Anchors, Composer, definePlugin, mount, Slots, useComposer } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Schema } from "effect"

/** Composer: a toolbar button that inserts a snippet, and the draft length. */
const Snippet = () => {
  const { draft, insert } = useComposer()
  return (
    <Button
      variant="ghost"
      size="sm"
      title={`${draft.length} caractères`}
      onClick={() => {
        void insert("Réponds en une phrase. ")
      }}
    >
      Concis
    </Button>
  )
}

export const plugin = definePlugin({
  id: "example-composer-snippet",
  name: "Example: composer snippet",
  inject: [Slots, Composer],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Composer.Toolbar, Snippet),
})
