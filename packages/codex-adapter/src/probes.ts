import { Effect, Option, Schema } from "effect"
import type { Scope } from "effect"

import { type CodexUiStatus, installCodexUi } from "./codex-react/index.ts"
import type { makeCodexServices } from "./codex-services.ts"
import { observeTraffic } from "./conformance/observe.ts"
import { type ConformanceContext, runConformance } from "./conformance/run.ts"
import type { DomWatcher } from "./dom.ts"
import { runFidelity } from "./fidelity/run.ts"
import type { AdapterEnvironment } from "./plugin.ts"
import type { BuildProfile } from "./profiles.ts"
import { makeScenes } from "./scenes.ts"

/** Core options, all optional (docs/specs/fidelity.md). */
const CoreOptions = Schema.Struct({
  /** Kit components rendered with the app's own components (docs/adr/0016). */
  nativeComponents: Schema.optionalKey(Schema.Array(Schema.Literal("button"))),
  /** Kit icons drawn with the app's glyphs (default true). */
  codexIcons: Schema.optionalKey(Schema.Boolean),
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
    }
  })

interface Selected {
  readonly appVersion: string
  readonly core: unknown
  readonly profile: BuildProfile
  readonly exact: boolean
}

interface Base {
  readonly theme: {
    readonly profile: string
    readonly source: string
    readonly missing: ReadonlyArray<string>
  }
  readonly watcher: DomWatcher
  readonly codex: Effect.Success<ReturnType<typeof makeCodexServices>>
  /** The app's React, resolved once by the core. */
  readonly codexUi: CodexUiStatus
  readonly tabs: ConformanceContext["tabs"]
  /** Checks of the native capabilities (built by native-services.ts). */
  readonly native: { readonly conformance: ConformanceContext["native"] }
}

/** A read-only app-server request: null when its response was decoded, else the error. */
const pingAppServer = (base: Base, profile: BuildProfile) =>
  base.codex.traffic.request(profile.conformance.request, {}).pipe(
    Effect.as(null),
    Effect.catch((error) => Effect.succeed(error.message)),
    Effect.timeoutOrElse({
      duration: "5 seconds",
      orElse: () => Effect.succeed("no response in 5 s"),
    }),
  )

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
    const observed = yield* observeTraffic(base.codex.rpc, base.codex.traffic)
    const scenes = makeScenes(document, profile)
    const context = yield* Effect.context()
    const run = <A>(effect: Effect.Effect<A>) => Effect.runPromiseWith(context)(effect)
    const conformance = {
      doc: document,
      appVersion,
      profile,
      exact: selected.exact,
      theme: base.theme,
      bridge: env.bridge !== undefined,
      observed,
      approvals: base.codex.approvals.seen,
      request: pingAppServer(base, profile),
      codex,
      codexReport,
      scenes,
      tabs: base.tabs,
      native: base.native.conformance,
    }
    env.probe?.("conformance", () => run(runConformance(conformance)))
    env.probe?.("fidelity", () =>
      run(
        runFidelity({
          doc: document,
          appVersion,
          profile,
          scenes,
          codex,
          themes: ["dark", "light"],
        }),
      ),
    )
  })
