import {
  AgentSettings,
  AppServer,
  Approvals,
  AppWindow,
  ChatNavigation,
  Composer,
  ContextMenu,
  ConversationState,
  definePlugin,
  Events,
  makeEventBus,
  Notifications,
  Panels,
  provide,
  Settings,
  Shortcuts,
  Sidebar,
  Slots,
  Tabs,
  Workspace,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { makeCodexServices } from "./codex-services.ts"
import { installProbes } from "./conformance/probes.ts"
import {
  autoApproveOf,
  CORE_ID,
  coreSettingsSection,
  makeSettings,
} from "./mods-settings/settings.ts"
import { makeNativeServices } from "./native/native-services.ts"
import { type BuildProfile, selectProfile } from "./profiles.ts"
import { installTheme } from "./theme/index.ts"
import type { CoreBridge } from "./traffic/channel.ts"
import { makeUiServices } from "./ui-services.ts"

/** What the renderer host knows about this page, beyond the Codex build. */
export interface AdapterEnvironment {
  /** The preload bridge, or undefined when the preload did not run (degraded mode). */
  readonly bridge: CoreBridge | undefined
  /** "<plugin>/<panel>" when this window was opened to show a plugin panel. */
  readonly windowPanel: string | null
  /** Receives diagnostics the host shows in __chatgptMod.diagnostics() (theme…). */
  readonly report?: (key: string, value: unknown) => void
  /** Registers an on-demand check the host runs with __chatgptMod.probe(name). */
  readonly probe?: (name: string, run: () => Promise<unknown>) => void
}

const Config = Schema.Struct({
  /** Codex version reported by the main process (app.getVersion()). */
  appVersion: Schema.String,
  /** Persisted settings: plugin id → key → JSON text. */
  settings: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String)),
  /** Core options (config.json plugins["codex-adapter"].config); invalid ones are ignored. */
  core: Schema.optionalKey(Schema.Unknown),
})

const warnings = (
  appVersion: string,
  profile: BuildProfile,
  exact: boolean,
  env: AdapterEnvironment,
) =>
  Effect.all([
    exact
      ? Effect.void
      : Effect.logWarning(
          `[chatgpt-mod] Codex ${appVersion} is not a verified build; using profile ${profile.name}`,
        ),
    env.bridge === undefined
      ? Effect.logWarning(
          "[chatgpt-mod] preload bridge missing: settings stay local, no interception",
        )
      : Effect.void,
  ])

/**
 * Core plugin publishing the SDK services for the running Codex build. Loaded first by the
 * renderer host; user plugins wait for these services through `inject`.
 */
export const makeCodexAdapter = (env: AdapterEnvironment) =>
  definePlugin({
    id: CORE_ID,
    name: "Codex adapter",
    config: Config,
    setup: (config) =>
      Effect.gen(function* () {
        const selected = selectProfile(config.appVersion)
        const { profile, exact } = selected
        yield* warnings(config.appVersion, profile, exact, env)
        const theme = yield* installTheme(document, config.appVersion)
        env.report?.("theme", theme)
        const events = makeEventBus()
        const ui = yield* makeUiServices(document, profile, env.bridge, env.windowPanel)
        const watcher = ui.watcher
        const settings = yield* makeSettings(window, env.bridge, config.settings)
        const codex = yield* makeCodexServices(window, profile, watcher, env.bridge, {
          exact,
          modules: ui.codexUi._tag === "Available" ? ui.codexUi.ui.react.modules : undefined,
          events,
          notifications: ui.notifications,
          autoApprove: autoApproveOf(settings),
        })
        const native = yield* makeNativeServices(document, profile, watcher, env.bridge)
        const build = { appVersion: config.appVersion, core: config.core, ...selected }
        yield* installProbes(env, build, {
          events,
          slots: ui.slots,
          theme,
          watcher,
          codex,
          codexUi: ui.codexUi,
          tabs: ui.tabsReport,
          native,
        })
        yield* coreSettingsSection(ui.slots, settings)
        yield* publish({ events, ui, settings, codex, native })
      }),
  })

interface CoreParts {
  readonly events: Events["Service"]
  readonly ui: Effect.Success<ReturnType<typeof makeUiServices>>
  readonly settings: Settings["Service"]
  readonly codex: Effect.Success<ReturnType<typeof makeCodexServices>>
  readonly native: Effect.Success<ReturnType<typeof makeNativeServices>>
}

/** Publishes the SDK services for the user plugins. */
const publish = ({ events, ui, settings, codex, native }: CoreParts) =>
  Effect.all([
    provide(Events, events),
    provide(Slots, ui.slots),
    provide(Sidebar, ui.sidebar),
    provide(Panels, ui.panels),
    provide(Tabs, ui.tabs),
    provide(Notifications, ui.notifications),
    provide(Settings, settings),
    provide(AppServer, codex.appServer),
    provide(ConversationState, { current: codex.conversation.current }),
    provide(ChatNavigation, codex.chatNavigation),
    provide(Approvals, codex.approvals),
    provide(Composer, codex.composer),
    provide(Workspace, codex.workspace),
    provide(AgentSettings, codex.agent),
    provide(ContextMenu, native.contextMenu),
    provide(AppWindow, native.appWindow),
    provide(Shortcuts, native.shortcuts),
  ])
