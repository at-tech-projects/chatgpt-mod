import type { CodexUiReport, CodexUiStatus } from "../codex-react/index.ts"
import type { BuildProfile } from "../profiles.ts"
import type { TabsHandle } from "../tabs/service.ts"
import type { Observed } from "./observe.ts"

export type CheckStatus = "ok" | "degraded" | "broken" | "skipped"

/** One thing the core relies on in this build, and what to update when it breaks. */
export interface Check {
  readonly id: string
  readonly status: CheckStatus
  readonly detail: string
  readonly source?: "observed" | "simulated" | "replayed"
  /** File (and key) to update, for checks that are not ok. */
  readonly fix?: string
}

export const check = (
  id: string,
  ok: boolean,
  detail: string,
  fix: string,
  failure: CheckStatus = "broken",
): Check =>
  ok ? { id, status: "ok", detail, source: "observed" } : { id, status: failure, detail, fix }

export const anchorCheck = (
  doc: Document,
  profile: BuildProfile,
  anchor: string,
  failure: CheckStatus,
): Check => {
  const resolve = profile.anchors[anchor]
  const fix = `${profile.source} (anchors["${anchor}"])`
  if (resolve === undefined) return check(`anchor.${anchor}`, false, "not in the profile", fix)
  const instances = resolve(doc).length
  return check(`anchor.${anchor}`, instances > 0, `${instances} instance(s)`, fix, failure)
}

export const trafficChecks = (
  view: Window,
  profile: BuildProfile,
  observed: Observed,
  bridge: boolean,
  /** Error of the read-only request, or null when its response was decoded. */
  request: string | null,
): ReadonlyArray<Check> => {
  const calls = [...observed.rpc.values()].reduce((sum, count) => sum + count, 0)
  const methods = observed.rpc.size
  return [
    check(
      "traffic.app-server",
      request === null,
      request === null
        ? `${profile.conformance.request} answered; ${observed.window} message(s) observed`
        : `${profile.conformance.request}: ${request}`,
      `${profile.source} (traffic) and packages/codex-adapter/src/protocol.ts`,
    ),
    check(
      "traffic.page-sender",
      profile.traffic.sender(view) !== null,
      "page → main sender",
      `${profile.source} (traffic.sender)`,
    ),
    check(
      "rpc.message-port",
      observed.rpc.has(profile.rpc.request),
      calls === 0
        ? "no RPC call decoded"
        : `${calls} call(s) of ${methods} method(s), ${profile.rpc.request} included`,
      `src/rpc-port.ts and ${profile.source} (rpc)`,
    ),
    check("bridge.preload", bridge, "preload bridge", "packages/loader/src/preload"),
  ]
}

export const screenChecks = (doc: Document, profile: BuildProfile): ReadonlyArray<Check> => [
  check(
    "composer.editor",
    doc.querySelector(profile.composer.editor) !== null,
    "composer editor",
    `${profile.source} (composer.editor)`,
  ),
  check(
    "sidebar.projects",
    profile.sidebarProjects(doc).length > 0,
    `${profile.sidebarProjects(doc).length} project(s) read from the sidebar`,
    `${profile.source} (sidebar, sidebarProjects)`,
    "degraded",
  ),
]

const seen = (id: string, count: number, what: string, missing: string): Check =>
  count > 0
    ? { id, status: "ok", detail: `${count} ${what}`, source: "observed" }
    : { id, status: "skipped", detail: missing }

/** Approvals and chat scope (docs/adr/0018, 0019); run on the home screen. */
export const chatChecks = (
  view: Window,
  profile: BuildProfile,
  observed: Observed,
  approvals: number,
): ReadonlyArray<Check> => {
  const doc = view.document
  const listed = profile.sidebarProjects(doc).flatMap((project) => project.chatIds)[0]
  return [
    check(
      "approvals.answer",
      profile.traffic.sender(view) !== null,
      "server requests answered with the page sender",
      `${profile.source} (traffic.sender, traffic.response)`,
    ),
    seen("approvals.requests", approvals, "approval request(s) decoded", "no approval request yet"),
    seen("chat.origin", observed.threads, "thread/started flags decoded", "no chat started yet"),
    check(
      "chat.active",
      profile.activeChat(doc) === null,
      "no chat on screen at home",
      `${profile.source} (activeChat)`,
    ),
    listed === undefined
      ? { id: "chat.listed", status: "skipped", detail: "no chat in the sidebar projects" }
      : check(
          "chat.listed",
          profile.chatListed(doc, listed),
          "sidebar chats recognized",
          `${profile.source} (chatListed)`,
          "degraded",
        ),
  ]
}

export const reactChecks = (
  profile: BuildProfile,
  status: CodexUiStatus,
  report: CodexUiReport,
): ReadonlyArray<Check> => {
  const fix = `${profile.source} (react)`
  if (status._tag === "Unavailable") {
    return [check("react.runtime", false, status.reason, fix, "degraded")]
  }
  const { ui } = status
  const missing = report.missingGlyphs.join(", ")
  return [
    check("react.runtime", true, `React ${ui.react.version}`, fix),
    check("react.button", ui.component("button") !== undefined, "app Button", fix, "degraded"),
    check("react.tooltip", ui.component("tooltip") !== undefined, "app Tooltip", fix, "degraded"),
    check(
      "react.icons",
      report.glyphs === report.wanted,
      `${report.glyphs}/${report.wanted} glyphs${missing === "" ? "" : ` (missing: ${missing})`}`,
      `${profile.source} (react.icons)`,
      "degraded",
    ),
    check(
      "react.native-button",
      report.nativeButton !== "pending",
      report.nativeButton,
      fix,
      "degraded",
    ),
  ]
}

export const settingsChecks = (doc: Document, profile: BuildProfile): ReadonlyArray<Check> => {
  const page = profile.settingsPage
  const fix = `${profile.source} (settingsPage)`
  return [
    check("settings.nav", doc.querySelector(page.nav) !== null, page.nav, fix),
    check("settings.nav-item", doc.querySelector(page.navItem) !== null, page.navItem, fix),
    check("settings.panel", doc.querySelector(page.panel) !== null, page.panel, fix),
    check(
      "settings.mods-entry",
      doc.querySelector("[data-chatgpt-mod-settings-nav]") !== null,
      "Mods entry injected",
      "src/settings-page.ts",
    ),
  ]
}

/** Tabs and navigation (docs/adr/0022), checked on the home screen. */
export const tabsChecks = (
  doc: Document,
  profile: BuildProfile,
  report: ReturnType<TabsHandle["report"]>,
): ReadonlyArray<Check> => {
  const fix = `${profile.source} (tabs) -> src/profile-26-1201-tabs.ts`
  const { tabs } = profile
  return [
    check(
      "tabs.controller",
      report.controller,
      report.reason ?? "app tab controller",
      `${fix} controller`,
    ),
    check(
      "tabs.registry",
      report.registry,
      "tab type registry (plugin tabs saved per chat and restored)",
      `${fix} registry`,
      "degraded",
    ),
    check(
      "tabs.scope",
      report.scope,
      "chat store above the main view",
      `${fix} scopeElement, scopeKey`,
    ),
    check(
      "tabs.layout",
      doc.querySelector(tabs.layout.selector) !== null,
      "layout of the tab panel (full view)",
      `${fix} layout, layoutToggle`,
      "degraded",
    ),
    check(
      "navigation.destinations",
      doc.querySelector(tabs.navigation.anchor) !== null,
      "app destinations in the main navigation",
      `${fix} navigation`,
    ),
  ]
}
