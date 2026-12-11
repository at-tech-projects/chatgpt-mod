import { DateTime, Effect } from "effect"

import type { CodexUiReport, CodexUiStatus } from "../codex-react/index.ts"
import type { BuildProfile } from "../profiles.ts"
import type { Scenes } from "../scenes.ts"
import type { TabsHandle } from "../tabs/service.ts"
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
  /** Approval requests decoded since the core started. */
  readonly approvals: () => number
  /** Sends the profile's read-only request; error message or null. */
  readonly request: Effect.Effect<string | null>
  readonly codex: CodexUiStatus
  readonly codexReport: CodexUiReport
  readonly scenes: Scenes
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
    const checks = [
      check("router", true, "app router", ""),
      ...settingsChecks(ctx.doc, ctx.profile),
    ]
    ctx.doc.querySelector<HTMLElement>("[data-chatgpt-mod-settings-nav] button")?.click()
    yield* Effect.sleep("300 millis")
    const anchors = ctx.profile.conformance.settings
    return [
      ...checks,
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
    const contextual = Object.entries(profile.conformance.contextual).map(
      ([anchor, reason]): Check => ({ id: `anchor.${anchor}`, status: "skipped", detail: reason }),
    )
    const checks: ReadonlyArray<Check> = [
      ...buildChecks(ctx),
      ...trafficChecks(doc.defaultView ?? window, profile, ctx.observed, ctx.bridge, request),
      ...home,
      ...native,
      ...settings,
      ...contextual,
      ...reactChecks(profile, ctx.codex, ctx.codexReport),
    ]
    const generatedAt = DateTime.formatIso(yield* DateTime.now)
    return {
      kind: "conformance",
      appVersion: ctx.appVersion,
      profile: profile.name,
      exact: ctx.exact,
      generatedAt,
      ok: checks.every((item) => item.status !== "broken"),
      ...summarize(ctx, checks),
      checks,
    }
  })
