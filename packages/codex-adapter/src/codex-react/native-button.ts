import type { NativeButtonHost } from "@chatgpt-mod/ui"

import type { CodexReact } from "./modules.ts"

/**
 * The kit's Button rendered by the app's own Button component, with the app's React, in an
 * island the kit owns (docs/adr/0016). Kit props map one to one onto the app's props.
 */
export const nativeButtonHost = (codex: CodexReact, button: unknown): NativeButtonHost => ({
  mount: (container) => {
    const root = codex.createRoot(container)
    return {
      render: (props) => {
        codex.flushSync(() => {
          root.render(
            codex.element(
              button,
              {
                ...props.dom,
                color: props.color,
                variant: props.variant,
                size: props.size,
                pill: props.pill,
                uniform: props.uniform,
                block: props.block || undefined,
                selected: props.selected || undefined,
                loading: props.loading || undefined,
                iconSize: props.iconSize,
              },
              props.text,
            ),
          )
        })
      },
      unmount: () => {
        root.unmount()
      },
    }
  },
})
