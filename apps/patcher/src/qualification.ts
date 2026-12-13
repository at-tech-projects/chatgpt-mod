import { Equal, Option, Schema } from "effect"

import { fidelityIssues } from "./qualification-fidelity.ts"

// Keep this independent of the checks returned by the candidate, including contextual checks.
const requirements = {
  core: ["build.profile", "bridge.preload"],
  transport: ["traffic.app-server", "traffic.page-sender", "rpc.message-port"],
  "app.overlay": ["anchor.app.overlay"],
  "window.title-bar": ["anchor.window.title-bar"],
  "window.caption-bar": ["anchor.window.caption-bar", "window.caption-bar.region"],
  "sidebar.projects-header": [
    "anchor.sidebar.projects-header",
    "behavior.sidebar.placement",
    "behavior.sidebar.click",
    "behavior.sidebar.cleanup",
  ],
  "sidebar.project-row": ["anchor.sidebar.project-row", "sidebar.projects"],
  "message.actions": ["anchor.message.actions"],
  "session.agent": ["behavior.session.agent"],
  "composer.toolbar": ["anchor.composer.toolbar", "composer.editor"],
  "settings.section": [
    "router",
    "settings.nav",
    "settings.nav-item",
    "settings.panel",
    "settings.mods-entry",
    "anchor.settings.section",
    "behavior.settings.open",
  ],
  conversation: ["chat.active", "chat.listed", "chat.origin", "behavior.chat.routing"],
  approvals: ["approvals.answer", "approvals.requests"],
  tabs: ["tabs.controller", "tabs.registry", "tabs.scope", "tabs.layout"],
  navigation: ["navigation.destinations"],
  "context-menu": ["menu.react", "menu.page", "menu.main"],
  window: ["window.state"],
  shortcuts: ["shortcuts.main"],
  ui: [
    "theme.variables",
    "react.runtime",
    "react.button",
    "react.tooltip",
    "react.icons",
    "react.native-button",
  ],
}

const Check = Schema.Struct({
  id: Schema.NonEmptyString,
  status: Schema.Literals(["ok", "degraded", "skipped", "broken"]),
  detail: Schema.NonEmptyString,
  fix: Schema.optionalKey(Schema.String),
  source: Schema.optionalKey(Schema.Literals(["observed", "replayed", "simulated"])),
})

// Pin the accepted witness independently of the renderer's verdict. No build selectors here.
const header = (present: boolean) =>
  Schema.Struct({
    hosts: Schema.Literal(present ? 1 : 0),
    beforeList: Schema.Literal(present),
    buttons: Schema.Literal(present ? 1 : 0),
    focusable: Schema.Literal(present),
  })
const observed = Schema.Literal("observed")
const observedHeader = (fields: Schema.Struct.Fields) =>
  Schema.is(Schema.Struct({ source: observed, header: Schema.Struct(fields) }))
const observedChat = (section: "message" | "agent" | "turns", expected: unknown) => {
  const matches = Schema.is(
    Schema.Struct({
      source: observed,
      testChat: Schema.Literal("A"),
      [section]: Schema.Unknown,
    }),
  )
  return (trace: unknown) => matches(trace) && Equal.equals(trace[section], expected)
}

const witnessProofs = new Map<string, (trace: unknown) => boolean>([
  [
    "behavior.sidebar.placement",
    observedHeader({
      mounted: header(true),
      rendered: header(true),
      absent: header(false),
      restored: header(true),
    }),
  ],
  [
    "behavior.sidebar.cleanup",
    observedHeader({ unloaded: header(false), nativeRestored: Schema.Literal(true) }),
  ],
  [
    "behavior.sidebar.click",
    observedHeader({
      actions: Schema.Tuple([
        Schema.Literal(0),
        Schema.Literal(1),
        Schema.Literal(2),
        Schema.Literal(2),
      ]),
    }),
  ],
  [
    "anchor.message.actions",
    observedChat("message", { chat: "A", id: "M", hosts: 1, actions: [0, 1], remaining: 0 }),
  ],
  [
    "behavior.session.agent",
    observedChat("agent", { chat: "A", views: [0, 1, 0], nativeVisible: [true, false, true] }),
  ],
  [
    "behavior.chat.routing",
    observedChat("turns", [
      { chat: "A", turn: 1, active: true, origin: "user" },
      { chat: "A", turn: 2, active: false, origin: "user" },
      { chat: "B", turn: 3, active: true, origin: "user" },
      { chat: "child", turn: 4, active: false, origin: "auxiliary" },
    ]),
  ],
])

const Report = Schema.Struct({
  kind: Schema.Literal("conformance"),
  source: Schema.optionalKey(observed),
  appVersion: Schema.NonEmptyString,
  profile: Schema.NonEmptyString,
  exact: Schema.Boolean,
  ok: Schema.Boolean,
  generatedAt: Schema.String,
  checks: Schema.Array(Check),
  witness: Schema.optionalKey(Schema.Unknown),
  fidelityPlan: Schema.optionalKey(Schema.Unknown),
})

const Diagnostics = Schema.Struct({
  appVersion: Schema.NonEmptyString,
  profile: Schema.NonEmptyString,
  exact: Schema.Literal(true),
  bridge: Schema.Literal(true),
})

interface Run {
  readonly conformance: unknown
  readonly fidelity: unknown
  readonly diagnostics: unknown
  readonly startedAt: string
  readonly finishedAt: string
}

interface Issue {
  readonly id: string
  readonly status: "broken" | "degraded" | "skipped" | "missing" | "invalid"
  readonly detail: string
  readonly fix?: string
}

const issuesFor = (
  id: string,
  checks: readonly (typeof Check.Type)[],
  witness: unknown,
): Issue[] => {
  const found = checks.filter((item) => item.id === id)
  const check = found[0]
  if (check === undefined) return [{ id, status: "missing", detail: "required evidence absent" }]
  if (found.length > 1) return [{ id, status: "invalid", detail: "duplicate evidence" }]
  if (check.status !== "ok") return [{ ...check, status: check.status }]
  if (check.source !== "observed") {
    return [{ id, status: "skipped", detail: `not observed (${check.source ?? "unknown source"})` }]
  }
  if (witnessProofs.get(id)?.(witness) === false) {
    return [
      {
        id,
        status: witness === undefined ? "missing" : "invalid",
        detail: "expected matching observed witness trace",
      },
    ]
  }
  return []
}

const integrityIssues = (run: Run, report: typeof Report.Type | undefined) => {
  if (report === undefined) return ["invalid or incomplete conformance report"]
  const problems: string[] = []
  const diagnostics = Schema.decodeUnknownOption(Diagnostics)(run.diagnostics)
  if (
    Option.isNone(diagnostics) ||
    diagnostics.value.appVersion !== report.appVersion ||
    diagnostics.value.profile !== report.profile
  ) {
    problems.push("missing or inconsistent build, profile or bridge diagnostics")
  }
  const time = Date.parse(report.generatedAt)
  if (!(Date.parse(run.startedAt) <= time && time <= Date.parse(run.finishedAt))) {
    problems.push("conformance outside this run")
  }
  if (!report.exact) problems.push("fallback profile")
  if (report.ok !== report.checks.every((item) => item.status !== "broken")) {
    problems.push("inconsistent conformance verdict")
  }
  const known = new Set(Object.values(requirements).flat())
  for (const item of report.checks) {
    if (!known.has(item.id)) problems.push(`unclassified check ${item.id} (${item.status})`)
  }
  return problems
}

/** Re-evaluates one run without trusting the probe's summary, counts or aggregate verdict. */
export const qualify = (run: Run) => {
  const report = Option.getOrUndefined(Schema.decodeUnknownOption(Report)(run.conformance))
  const checks = report?.checks ?? []
  const blockers = integrityIssues(run, report)
  const evidence = (id: string) => issuesFor(id, checks, report?.witness)
  if (requirements.core.some((id) => evidence(id).length > 0)) blockers.push("core unavailable")
  const fidelity: Issue[] =
    report === undefined
      ? [{ id: "fidelity", status: "invalid", detail: "no conformance report to compare against" }]
      : fidelityIssues(report.fidelityPlan, run.fidelity, report, run.finishedAt)
  const capabilities = Object.entries(requirements).map(([id, required]) => {
    const issues = required.flatMap(evidence)
    if (id === "ui" && fidelity.length > 0) {
      issues.push({ id: "fidelity", status: "broken", detail: "UI fidelity not qualified" })
    }
    return {
      id,
      required: id === "ui" ? [...required, "fidelity"] : [...required],
      issues,
      ok: blockers.length === 0 && issues.length === 0,
    }
  })
  capabilities.push({
    id: "fidelity",
    required: ["fidelity.dark", "fidelity.light"],
    ok: blockers.length === 0 && fidelity.length === 0,
    issues: fidelity,
  })
  const ok = blockers.length === 0 && capabilities.every((item) => item.ok)
  const summary = [
    `Strict qualification: ${ok ? "passed" : "blocked"}`,
    ...blockers,
    ...capabilities.flatMap(({ id, issues }) =>
      issues.map(
        (item) =>
          `${id}: ${item.status} ${item.id} — ${item.detail}${item.fix === undefined ? "" : ` -> ${item.fix}`}`,
      ),
    ),
  ]
  return {
    appVersion: report?.appVersion,
    profile: report?.profile,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    ok,
    blockers,
    capabilities,
    summary,
  }
}
