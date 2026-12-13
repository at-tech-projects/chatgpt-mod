import { DateTime, Effect } from "effect"
import type { Scope } from "effect"

import type { CodexUiStatus } from "../codex-react/index.ts"
import type { Scenes, Theme } from "../conformance/scenes.ts"
import type { BuildProfile } from "../profiles.ts"
import { type ColorReader, colorReader } from "./color.ts"
import { firstVisible, measurePair, type PairResult } from "./pair.ts"
import { BUTTON_MATRIX, renderButton, SAMPLES } from "./samples.tsx"
import { codexButtons, codexTooltip, openMenu } from "./scenes.ts"
import { summarize } from "./summary.ts"
import type { FidelityPart, FidelityReference, Scene } from "./types.ts"

export interface FidelityContext {
  readonly doc: Document
  readonly appVersion: string
  readonly profile: BuildProfile
  readonly scenes: Scenes
  readonly codex: CodexUiStatus
  readonly themes: ReadonlyArray<Theme>
}

const CONTROL: ReadonlyArray<FidelityPart> = [
  { name: "button", codex: "", kit: ".cgm-button", properties: "control" },
]
const ICON_CONTROL: ReadonlyArray<FidelityPart> = [
  { name: "button", codex: "", kit: ".cgm-button", properties: "icon-control" },
]

/** Opens the kit tooltip (React emulates pointerenter from pointerover). */
const hover = (host: Element) => {
  const trigger = host.querySelector("button")
  trigger?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }))
}

const noReference = (id: string, scene: Scene, theme: Theme): PairResult => ({
  id,
  scene,
  theme,
  status: "no-reference",
  parts: [],
})

/** The kit button matrix against the app's own Button, rendered by the app's React. */
const measureButtons = (ctx: FidelityContext, theme: Theme, read: ColorReader) =>
  Effect.scoped(
    Effect.gen(function* () {
      const container = yield* codexButtons(ctx.doc, ctx.codex, BUTTON_MATRIX)
      if (container === null) return [noReference("button.matrix", "home", theme)]
      return yield* Effect.forEach(BUTTON_MATRIX, (button) =>
        Effect.gen(function* () {
          const element = container.querySelector(`[data-fidelity-id="${button.id}"]`)
          if (element === null) return noReference(button.id, "home", theme)
          const parts = button.uniform === true ? ICON_CONTROL : CONTROL
          const measured = yield* measurePair(element, renderButton(button), parts, read)
          return { id: button.id, scene: "home", theme, ...measured } satisfies PairResult
        }),
      )
    }),
  )

const measureReference = (
  ctx: FidelityContext,
  reference: FidelityReference,
  theme: Theme,
  read: ColorReader,
  opened: unknown,
) =>
  Effect.gen(function* () {
    const element =
      reference.scene === "menu"
        ? opened instanceof HTMLElement &&
          opened.matches(reference.codex) &&
          opened.getClientRects().length > 0
          ? opened
          : undefined
        : firstVisible(ctx.doc, reference.codex)
    if (element === undefined) return noReference(reference.id, reference.scene, theme)
    const prepare = reference.sample === "tooltip" ? hover : undefined
    const sample =
      reference.sample === "switch" && reference.matchChecked === true
        ? SAMPLES.switch(element.getAttribute("aria-checked") === "true")
        : SAMPLES[reference.sample]()
    const measured = yield* measurePair(element, sample, reference.parts, read, prepare)
    return { id: reference.id, scene: reference.scene, theme, ...measured } satisfies PairResult
  })

/** References of a scene, measured in one theme; `open` sets the scene up for each theme. */
const measureScene = (
  ctx: FidelityContext,
  scene: Scene,
  read: ColorReader,
  open: Effect.Effect<unknown, never, Scope.Scope> = Effect.void,
) =>
  Effect.forEach(ctx.themes, (theme) =>
    Effect.scoped(
      Effect.gen(function* () {
        yield* ctx.scenes.theme(theme)
        const opened = yield* open
        const references = ctx.profile.fidelity.references.filter((item) => item.scene === scene)
        const pairs = yield* Effect.forEach(references, (reference) =>
          measureReference(ctx, reference, theme, read, opened),
        )
        return scene === "home" ? [...(yield* measureButtons(ctx, theme, read)), ...pairs] : pairs
      }),
    ),
  ).pipe(Effect.map((results) => results.flat()))

/**
 * Measured fidelity of the kit against the running app: the button matrix and every reference
 * pair of the profile, in each theme, on home, in a native menu, on an app tooltip and in
 * Settings. Leaves the app on home, in its own theme.
 */
export const runFidelity = (ctx: FidelityContext) =>
  Effect.gen(function* () {
    yield* ctx.scenes.ready
    yield* ctx.scenes.freeze
    const read = colorReader(ctx.doc)
    yield* ctx.scenes.home
    const home = yield* measureScene(ctx, "home", read)
    const menu = yield* measureScene(ctx, "menu", read, openMenu(ctx.doc, ctx.profile))
    const tooltip = yield* measureScene(ctx, "tooltip", read, codexTooltip(ctx.doc, ctx.codex))
    yield* ctx.scenes.settings
    const settings = yield* measureScene(ctx, "settings", read)
    yield* ctx.scenes.home
    const pairs = [...home, ...menu, ...tooltip, ...settings]
    return {
      kind: "fidelity",
      appVersion: ctx.appVersion,
      profile: ctx.profile.name,
      themes: ctx.themes,
      generatedAt: DateTime.formatIso(yield* DateTime.now),
      summary: summarize(ctx.appVersion, ctx.profile.name, pairs),
      pairs,
    }
  }).pipe(Effect.scoped)
