import { DateTime, Effect, Option, Schema } from "effect"

import type { CodexUiReport, CodexUiStatus } from "../codex-react/index.ts"
import { BUTTON_MATRIX } from "../fidelity/samples.tsx"
import type { BuildProfile } from "../profiles.ts"
import type { Scenes } from "../scenes.ts"
import type { TabsHandle } from "../tabs/service.ts"
import { openMods, Witness, witnessChecks } from "./behavior.ts"
import {
  anchorCheck,
  chatChecks,
  type Check,
  check,
  type CheckStatus,
  reactChecks,
  screenChecks,
  settingsChecks,
  tabsChecks,
  trafficChecks,
} from "./checks.ts"
import type { Observed } from "./observe.ts"

export interface ConformanceContext {
  readonly doc: Document
  readonly appVersion: string
  readonly profile: BuildProfile
  readonly exact: boolean
  readonly theme: {
    readonly profile: string
    readonly source: string
    readonly missing: ReadonlyArray<string>
  }
  readonly bridge: boolean
  readonly observed: Observed
  /** Only provided by a driver exercising the isolated witness. */
  readonly witness?: Witness
  /** Approval requests decoded since the core started. */
  readonly approvals: () => number
  /** Sends the profile's read-only request; error message or null. */
  readonly request: Effect.Effect<string | null>
  readonly codex: CodexUiStatus
  readonly codexReport: CodexUiReport
  readonly scenes: Pick<Scenes, "ready" | "home" | "settings">
  readonly tabs: TabsHandle["report"]
  /** Checks of the native capabilities (menus, windows, shortcuts), run on the home screen. */
  readonly native: Effect.Effect<ReadonlyArray<Check>>
}

const STATUSES: ReadonlyArray<CheckStatus> = ["ok", "degraded", "broken", "skipped"]

/** Waits until RPC calls have been seen, for at most `limit` polls of 250 ms. */
const awaitRpc = (observed: Observed, request: string, limit = 24) =>
  Effect.gen(function* () {
    for (let poll = 0; poll < limit; poll += 1) {
      if (observed.rpc.has(request)) return
      yield* Effect.sleep("250 millis")
    }
  })

const settingsScreen = (ctx: ConformanceContext) =>
  Effect.gen(function* () {
    if (!(yield* ctx.scenes.settings)) {
      return [check("router", false, "app router not found", `${ctx.profile.source} (react)`)]
    }
    const activation = yield* openMods(ctx.doc, ctx.profile)
    const anchors = ctx.profile.conformance.settings
    return [
      check("router", true, "app router", ""),
      ...settingsChecks(ctx.doc, ctx.profile),
      activation,
      ...anchors.map((anchor) => anchorCheck(ctx.doc, ctx.profile, anchor, "broken")),
    ]
  })

const summarize = (ctx: ConformanceContext, checks: ReadonlyArray<Check>) => {
  const counts = Object.fromEntries(
    STATUSES.map((status) => [status, checks.filter((item) => item.status === status).length]),
  )
  const head = `Codex ${ctx.appVersion}, profile ${ctx.profile.name}${ctx.exact ? "" : " (fallback)"}: ${STATUSES.map((status) => `${counts[status] ?? 0} ${status}`).join(", ")}`
  const lines = checks
    .filter((item) => item.status === "broken" || item.status === "degraded")
    .map((item) => `${item.status} ${item.id}: ${item.detail} -> update ${item.fix ?? "?"}`)
  return { counts, summary: [head, ...lines] }
}

const buildChecks = (ctx: ConformanceContext) => [
  check(
    "build.profile",
    ctx.exact,
    `app ${ctx.appVersion} -> profile ${ctx.profile.name}`,
    "packages/codex-adapter/src/profiles.ts (add a profile for this build)",
    "degraded",
  ),
  check(
    "theme.variables",
    ctx.theme.missing.length === 0,
    ctx.theme.missing.length === 0
      ? "all mapped variables defined"
      : `missing: ${ctx.theme.missing.join(", ")}`,
    ctx.theme.source,
  ),
]

const fidelityPlan = (profile: BuildProfile) => [
  ...BUTTON_MATRIX.map(({ id }) => ({ id, scene: "home", parts: ["button"] })),
  ...profile.fidelity.references.map(({ id, scene, parts }) => ({
    id,
    scene,
    parts: parts.map((part) => part.name),
  })),
]

// Reject malformed or unredacted input before it can reach the checks or the archived report.
const decodeWitness = Schema.decodeUnknownOption(Witness, { onExcessProperty: "error" })
const contextualChecks = ({ profile, witness: input }: ConformanceContext) => {
  const witness = Option.getOrUndefined(decodeWitness(input))
  const evidence = witnessChecks(witness, profile)
  const checks =
    input !== undefined && witness === undefined
      ? evidence.map(({ id }) => check(id, false, "invalid witness", "isolated campaign"))
      : [...evidence]
  for (const [anchor, reason] of Object.entries(profile.conformance.contextual)) {
    const id = `anchor.${anchor}`
    if (!checks.some((item) => item.id === id))
      checks.push({ id, status: "skipped", detail: reason })
  }
  return { witness, checks }
}

/**
 * Live contract check of the adapter on the running build: theme variables, anchors on the home
 * and Settings screens, traffic decoders, the app's React and icons. Leaves the app on home.
 */
export const runConformance = (ctx: ConformanceContext) =>
  Effect.gen(function* () {
    const { doc, profile } = ctx
    yield* ctx.scenes.ready
    const request = yield* ctx.request
    yield* awaitRpc(ctx.observed, profile.rpc.request)
    yield* ctx.scenes.home
    const home = [
      ...profile.conformance.home.map((anchor) => anchorCheck(doc, profile, anchor, "broken")),
      ...profile.conformance.optional.map((anchor) =>
        anchorCheck(doc, profile, anchor, "degraded"),
      ),
      ...screenChecks(doc, profile),
      ...chatChecks(doc.defaultView ?? window, profile, ctx.observed, ctx.approvals()),
      ...tabsChecks(doc, profile, ctx.tabs()),
    ]
    const native = yield* ctx.native
    const settings = yield* settingsScreen(ctx)
    yield* ctx.scenes.home
    const contextual = contextualChecks(ctx)
    const checks: ReadonlyArray<Check> = [
      ...buildChecks(ctx),
      ...trafficChecks(doc.defaultView ?? window, profile, ctx.observed, ctx.bridge, request),
      ...home,
      ...native,
      ...settings,
      ...contextual.checks,
      ...reactChecks(profile, ctx.codex, ctx.codexReport),
    ]
    const generatedAt = DateTime.formatIso(yield* DateTime.now)
    return {
      kind: "conformance",
      appVersion: ctx.appVersion,
      profile: profile.name,
      exact: ctx.exact,
      generatedAt,
      fidelityPlan: fidelityPlan(profile),
      witness: contextual.witness,
      ok: checks.every((item) => item.status !== "broken"),
      ...summarize(ctx, checks),
      checks,
    }
  })
