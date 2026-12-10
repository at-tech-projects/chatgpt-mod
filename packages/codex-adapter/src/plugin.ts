import { definePlugin, provide, Settings, Sidebar, Slots } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { addStyle, watchDom } from "./dom.ts"
import { selectProfile } from "./profiles.ts"
import { makeLocalSettings } from "./settings.ts"
import { HIDDEN_ATTRIBUTE, makeSidebar } from "./sidebar.ts"
import { makeSlots } from "./slots.ts"
import { installTheme } from "./theme/index.ts"

const Config = Schema.Struct({
  /** Codex version reported by the main process (app.getVersion()). */
  appVersion: Schema.String,
})

/**
 * Core plugin publishing the SDK services for the running Codex build. Loaded first by the
 * renderer host; user plugins wait for these services through `inject`.
 */
export const codexAdapter = definePlugin({
  id: "codex-adapter",
  name: "Codex adapter",
  config: Config,
  setup: (config) =>
    Effect.gen(function* () {
      const { profile, exact } = selectProfile(config.appVersion)
      if (!exact) {
        yield* Effect.logWarning(
          `[chatgpt-mod] Codex ${config.appVersion} is not a verified build; using profile ${profile.name}`,
        )
      }
      yield* addStyle(document, `[${HIDDEN_ATTRIBUTE}] { display: none !important; }`)
      yield* installTheme(document, config.appVersion)
      const watcher = yield* watchDom(document)
      yield* provide(Slots, yield* makeSlots(document, profile, watcher))
      yield* provide(Sidebar, yield* makeSidebar(document, profile, watcher))
      yield* provide(Settings, makeLocalSettings(window))
    }),
})
