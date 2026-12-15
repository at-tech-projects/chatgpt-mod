import { useReadable } from "@chatgpt-mod/sdk"
import { Icon, type IconName, iconNames } from "@chatgpt-mod/ui"
import type { ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"

import type { CodexReact } from "../codex-react/modules.ts"
import { isObject, prop } from "../codex-react/reflect.ts"
import { SURFACE_ATTRIBUTES } from "../surfaces/attributes.ts"
import type { PanelRegistry } from "../surfaces/panel-registry.ts"

type Props = Readonly<Record<string, unknown>>

const roots = new WeakMap<object, Root>()

/**
 * A component of the app's React whose element the core renders into with its own React: how
 * plugin content and kit icons enter the app's tab strip and navigation (docs/adr/0022). The
 * reverse of the native button island of docs/adr/0016.
 */
const hostIsland =
  (
    codex: CodexReact,
    tag: "div" | "span",
    style: Readonly<Record<string, string | number>>,
    render: (props: Props) => ReactNode,
    attributes?: (props: Props) => Record<string, unknown>,
  ) =>
  (props: Props) => {
    const ref = codex.hook("useRef", null)
    codex.hook(
      "useLayoutEffect",
      () => {
        const element = prop(ref, "current")
        if (!(element instanceof HTMLElement) || !isObject(ref)) return
        const root = createRoot(element)
        roots.set(ref, root)
        return () => {
          roots.delete(ref)
          // The app is committing: unmount the core's root right after.
          queueMicrotask(() => {
            root.unmount()
          })
        }
      },
      [],
    )
    codex.hook("useLayoutEffect", () => {
      if (isObject(ref)) roots.get(ref)?.render(render(props))
    })
    return codex.element(tag, { ref, style, ...attributes?.(props) })
  }

const isIconName = (name: unknown): name is IconName => iconNames.some((icon) => icon === name)

/** A kit icon in the app's React (drawn with the app's glyph when the core found it). */
export const iconIsland = (codex: CodexReact, size: number) =>
  hostIsland(codex, "span", { display: "inline-flex", flexShrink: 0 }, (props) =>
    isIconName(props["name"]) ? <Icon name={props["name"]} size={size} /> : null,
  )

const MISSING_STYLE = { padding: 24, color: "var(--color-text-secondary, GrayText)" }

/** Content of a plugin tab: the registered component, while its plugin runs. */
const Hosted = ({ registry, panelKey }: { registry: PanelRegistry; panelKey: string }) => {
  const panel = useReadable(registry.all).get(panelKey)
  if (panel === undefined) {
    return <p style={MISSING_STYLE}>{`Contenu indisponible : ${panelKey} n'est pas actif.`}</p>
  }
  const Component = panel.component
  return <Component />
}

/** Fills the tab panel; scrolls when the plugin's content is taller. */
const CONTENT_STYLE = { height: "100%", minHeight: 0, overflow: "auto" }

export const contentIsland = (
  codex: CodexReact,
  registry: PanelRegistry,
  keyOf: (props: Props) => string | undefined,
) =>
  hostIsland(
    codex,
    "div",
    CONTENT_STYLE,
    (props) => {
      const key = keyOf(props)
      return key === undefined ? null : <Hosted registry={registry} panelKey={key} />
    },
    (props) => ({
      [SURFACE_ATTRIBUTES.tab]: keyOf(props),
      hidden: props["isVisible"] === false,
    }),
  )
