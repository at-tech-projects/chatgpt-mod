import type { Events, Slots } from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"
import type { Scope } from "effect"

import { type CodexUiStatus, installCodexUi } from "./codex-react/index.ts"
import { observeCore, type ProbeServices } from "./conformance/observe.ts"
import { installRoutingWitness } from "./conformance/routing-witness.ts"
import { type ConformanceContext, runConformance } from "./conformance/run.ts"
import { runStrictConformance } from "./conformance/strict.ts"
import type { DomWatcher } from "./dom.ts"
import { runFidelity } from "./fidelity/run.ts"
import type { AdapterEnvironment } from "./plugin.ts"

/** Core options, all optional (docs/specs/fidelity.md). */
const CoreOptions = Schema.Struct({
  /** Kit components rendered with the app's own components (docs/adr/0016). */
  nativeComponents: Schema.optionalKey(Schema.Array(Schema.Literal("button"))),
  /** Kit icons drawn with the app's glyphs (default true). */
  codexIcons: Schema.optionalKey(Schema.Boolean),
  /** Enabled only in the disposable profile prepared by the qualification driver. */
  qualification: Schema.optionalKey(Schema.Boolean),
  qualificationChatId: Schema.optionalKey(Schema.NonEmptyString),
  qualificationMessageId: Schema.optionalKey(Schema.NonEmptyString),
})

type CoreOptions = typeof CoreOptions.Type

const coreOptions = (raw: unknown) =>
  Effect.gen(function* () {
    const decoded =
      raw === undefined ? Option.some({}) : Schema.decodeUnknownOption(CoreOptions)(raw)
    if (Option.isNone(decoded)) {
      yield* Effect.logWarning("[chatgpt-mod] invalid codex-adapter options ignored")
    }
    const options: CoreOptions = Option.getOrElse(decoded, (): CoreOptions => ({}))
    return {
      codexIcons: options.codexIcons ?? true,
      nativeButton: options.nativeComponents?.includes("button") === true,
      qualification: options.qualification === true,
      chatId: options.qualificationChatId,
      messageId: options.qualificationMessageId,
    }
  })

interface Selected {
  readonly appVersion: string
  readonly core: unknown
  readonly profile: ConformanceContext["profile"]
  readonly exact: boolean
}

interface Base {
  readonly events: Events["Service"]
  readonly slots: Slots["Service"]
  readonly theme: ConformanceContext["theme"]
  readonly watcher: DomWatcher
  readonly codex: ProbeServices
  /** The app's React, resolved once by the core. */
  readonly codexUi: CodexUiStatus
  readonly tabs: ConformanceContext["tabs"]
  /** Checks of the native capabilities (built by native-services.ts). */
  readonly native: { readonly conformance: ConformanceContext["native"] }
}

/**
 * Hands the app's glyphs (and, opt-in, its Button) to the kit, then registers the conformance
 * and fidelity probes the host runs on demand (`__chatgptMod.probe(name)`).
 */
export const installProbes = (
  env: AdapterEnvironment,
  selected: Selected,
  base: Base,
): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    const { profile, appVersion } = selected
    const options = yield* coreOptions(selected.core)
    const codex = base.codexUi
    const codexReport = yield* installCodexUi(document, profile, codex, base.watcher, options)
    env.report?.("codexUi", codexReport)
    const context = yield* Effect.context()
    const run = Effect.runPromiseWith(context)
    const conformance = {
      doc: document,
      appVersion,
      profile,
      exact: selected.exact,
      theme: base.theme,
      bridge: env.bridge !== undefined,
      ...(yield* observeCore(document, profile, base.codex)),
      codex,
      codexReport,
      tabs: base.tabs,
      native: base.native.conformance,
    }
    env.probe?.("conformance", () => run(runConformance(conformance)))
    env.probe?.("fidelity", () => run(runFidelity({ ...conformance, themes: ["dark", "light"] })))
    if (!options.qualification || env.windowPanel !== null || !selected.exact) return
    const takeTurns = yield* installRoutingWitness(
      env,
      base.events,
      base.codex.conversation,
      base.codex.appServer,
    )
    const campaign = {
      takeTurns,
      activeChat: () => base.codex.conversation.current.get().chatId,
      chatId: options.chatId,
      messageId: options.messageId,
    }
    const services = { slots: base.slots, surfaces: base.codex.surfaces }
    env.probe?.("conformance-strict", () =>
      run(runStrictConformance(conformance, campaign, services)),
    )
  })
