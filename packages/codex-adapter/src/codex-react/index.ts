import { KitHost } from "@chatgpt-mod/ui"
import { Effect } from "effect"

import type { DomWatcher } from "../dom.ts"
import type { BuildProfile } from "../profiles.ts"
import { componentAbove, providersAbove } from "./fiber.ts"
import { codexGlyphs } from "./glyphs.ts"
import { type CodexReact, findCodexReact, loadModuleCache } from "./modules.ts"
import { nativeButtonHost } from "./native-button.ts"

type CodexComponent = "button" | "tooltip"

/** The app's React and the components the profile can find from what they rendered. */
export interface CodexUi {
  readonly react: CodexReact
  /** The component type, found from an element it rendered on screen, or undefined. */
  readonly component: (name: CodexComponent) => unknown
  /** Wraps an element in the app's context values (snapshot taken around a rendered element). */
  readonly withContexts: (element: unknown) => unknown
}

export type CodexUiStatus =
  | { readonly _tag: "Available"; readonly ui: CodexUi }
  | { readonly _tag: "Unavailable"; readonly reason: string }

const makeUi = (doc: Document, profile: BuildProfile, react: CodexReact): CodexUi => ({
  react,
  component: (name): unknown => {
    const spec = profile.react.components[name]
    return [...doc.querySelectorAll(spec.selector)]
      .map((element) => componentAbove(element, spec.props))
      .find((type) => type !== undefined)
  },
  withContexts: (element) => {
    const anchor = doc.querySelector(profile.react.contextElement)
    const providers = anchor === null ? [] : providersAbove(anchor)
    return providers.reduce(
      (child, { context, value }) => react.element(context, { value }, child),
      element,
    )
  },
})

/** Finds the app's React through its bundler's module cache (docs/adr/0016). */
export const resolveCodexUi = (doc: Document, profile: BuildProfile) =>
  Effect.gen(function* () {
    const modules = yield* loadModuleCache(doc, profile.react.runtimeExport)
    if (modules === null) {
      const reason = `no module script exports ${profile.react.runtimeExport}`
      return { _tag: "Unavailable", reason } satisfies CodexUiStatus
    }
    const react = findCodexReact(modules)
    if (typeof react === "string")
      return { _tag: "Unavailable", reason: react } satisfies CodexUiStatus
    return { _tag: "Available", ui: makeUi(doc, profile, react) } satisfies CodexUiStatus
  })

export interface CodexUiOptions {
  /** Draw kit icons with the app's glyphs (default true). */
  readonly codexIcons: boolean
  /** Render kit buttons with the app's Button (default false, docs/adr/0016). */
  readonly nativeButton: boolean
}

/** What the core handed to the kit, for diagnostics and conformance. */
export interface CodexUiReport {
  /** Shape of the app's Button without shape props (null = not measured yet). */
  buttonPill: boolean | null
  glyphs: number
  readonly wanted: number
  missingGlyphs: ReadonlyArray<string>
  nativeButton: "off" | "pending" | "active"
}

/** Whether the app's Button has rounded ends when no shape is given (app-wide setting). */
const defaultPill = (doc: Document, ui: CodexUi) => {
  const button = ui.component("button")
  if (button === undefined) return
  const container = doc.createElement("div")
  const root = ui.react.createRoot(container)
  try {
    ui.react.flushSync(() => {
      root.render(
        ui.withContexts(ui.react.element(button, { color: "secondary", variant: "soft" }, "x")),
      )
    })
    const rendered = container.querySelector("button")
    return rendered === null ? undefined : rendered.dataset["pill"] !== undefined
  } finally {
    root.unmount()
  }
}

const tryGlyphs = (doc: Document, profile: BuildProfile, ui: CodexUi, report: CodexUiReport) => {
  const glyphs = codexGlyphs(doc, ui.react, profile.react.icons.module, profile.react.icons.names)
  const found = Object.keys(glyphs)
  if (found.length === 0) return
  report.glyphs = found.length
  report.missingGlyphs = Object.keys(profile.react.icons.names).filter((name) => !(name in glyphs))
  return KitHost.provideIconGlyphs(glyphs)
}

/**
 * Hands the app's glyphs and (opt-in) Button to the kit until the scope closes. The icon library
 * or the button may load after the core starts: each is retried on DOM changes until found.
 */
export const installCodexUi = (
  doc: Document,
  profile: BuildProfile,
  status: CodexUiStatus,
  watcher: DomWatcher,
  options: CodexUiOptions,
) =>
  Effect.gen(function* () {
    const report: CodexUiReport = {
      buttonPill: null,
      glyphs: 0,
      wanted: Object.keys(profile.react.icons.names).length,
      missingGlyphs: [],
      nativeButton: options.nativeButton ? "pending" : "off",
    }
    if (status._tag === "Unavailable") return report
    const ui = status.ui
    const restore: Array<() => void> = []
    const attempt = () => {
      if (options.codexIcons && report.glyphs === 0) {
        const undo = tryGlyphs(doc, profile, ui, report)
        if (undo !== undefined) restore.push(undo)
      }
      if (report.buttonPill === null) {
        const pill = defaultPill(doc, ui)
        if (pill !== undefined) {
          report.buttonPill = pill
          restore.push(KitHost.provideDefaults({ buttonPill: pill }))
        }
      }
      const button = report.nativeButton === "pending" ? ui.component("button") : undefined
      if (button !== undefined) {
        restore.push(KitHost.provideNativeButton(nativeButtonHost(ui.react, button)))
        report.nativeButton = "active"
      }
    }
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const undo of restore.toReversed()) undo()
      }),
    )
    attempt()
    yield* watcher.subscribe(attempt)
    return report
  })
