import { HOST_GLOBAL, type HostBoot, PROTOCOL_VERSION } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

import { settingsSnapshot } from "./persistence/config-store.ts"
import { readText } from "./persistence/files.ts"
import { discoverPlugins, readModConfig } from "./plugins.ts"
import type { LoaderSettings } from "./settings.ts"

export class PageScriptError extends Schema.TaggedError<
  PageScriptError,
  { readonly brand: unique symbol }
>()("PageScriptError", { url: Schema.String, message: Schema.String }) {}

/** A loaded app:// page that accepts scripts (Electron webContents in production). */
export interface AppPage {
  readonly url: string
  /** Enabled bundles in this document, including setup calls during injection. */
  readonly plugins?: Set<string>
  readonly run: (script: string) => Effect.Effect<unknown, PageScriptError>
}

const bootScript = (boot: HostBoot) =>
  `globalThis[${JSON.stringify(HOST_GLOBAL)}].configure(${JSON.stringify(boot)})`

/**
 * Installs the renderer host, hands it the user configuration, then runs each enabled plugin
 * bundle. Files are read on every page load, so reloading a window picks up rebuilt plugins.
 */
export const injectInto = (page: AppPage, settings: LoaderSettings) =>
  Effect.gen(function* () {
    const host = yield* readText(settings.hostFile)
    const config = yield* readModConfig(settings.configFile)
    const bundles = yield* discoverPlugins(settings.pluginsDir, config, settings.excludedPlugins)
    const configs = Object.fromEntries(
      Object.entries(config.plugins).flatMap(([id, entry]) =>
        entry.config === undefined ? [] : [[id, entry.config]],
      ),
    )
    yield* page.run(host)
    yield* page.run(
      bootScript({
        protocol: PROTOCOL_VERSION,
        appVersion: settings.appVersion,
        configs,
        settings: settingsSnapshot(config),
      }),
    )
    for (const bundle of bundles) {
      page.plugins?.add(bundle.manifest.id)
      yield* page.run(bundle.source).pipe(
        Effect.catch((error) => {
          page.plugins?.delete(bundle.manifest.id)
          return Effect.logWarning(
            `[chatgpt-mod] ${bundle.manifest.id} failed to run: ${error.message}`,
          )
        }),
      )
    }
    yield* Effect.logInfo(`[chatgpt-mod] ${bundles.length} plugin(s) injected into ${page.url}`)
  })
