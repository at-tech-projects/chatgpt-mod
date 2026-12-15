import { appendFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { PRELOAD_FILE } from "@chatgpt-mod/protocol"
import { Cause, Effect, Layer, Logger } from "effect"

import { installBridge } from "./bridge.ts"
import {
  appDataDir,
  appExeDir,
  appVersion,
  homeDir,
  onAppPage,
  registerSessionPreload,
} from "./electron/bridge.ts"
import { installNativeBridge } from "./electron/native.ts"
import { injectInto } from "./inject.ts"
import {
  codexHomeOf,
  guardSharedConfig,
  officialAppDirOf,
  privateCodexHomeOf,
} from "./persistence/shared-config.ts"
import { resolveLogFile, resolveSettings } from "./settings.ts"

/**
 * The main process has no visible console: logs go to the file named by the patcher for this
 * launch, else to loader.log next to the loader (see resolveLogFile).
 */
const fileLogger = (file: string) =>
  Logger.make((options) => {
    try {
      appendFileSync(file, `${Logger.formatSimple.log(options)}\n`)
    } catch {
      // Logging must never break the app.
    }
  })

/**
 * Entry point required by the bootstrap stub that the patcher prepends to the app's main
 * script (see docs/adr/0002). Runs before the app code, so listeners are in place before the
 * first window exists. Never throws: a broken loader must not prevent the app from starting.
 *
 * @public consumed by the bootstrap stub, not by repository code
 */
export const start = (options: { readonly loaderFile: string }) => {
  const logFile = Effect.runSync(resolveLogFile(options.loaderFile))
  const logs = Logger.layer([fileLogger(logFile)], {
    mergeWithExisting: true,
  })
  const run = (effect: Effect.Effect<void>) =>
    // Entry point of the main-process loader: the logger layer is provided here only.
    // oxlint-disable-next-line effecttsgo/strict-effect-provide
    Effect.runFork(effect.pipe(Effect.provide(Layer.mergeAll(logs))))
  const settings = Effect.runSync(resolveSettings(options.loaderFile, appDataDir(), appVersion()))
  run(Effect.logInfo("[chatgpt-mod] loader started", settings))
  // Lives as long as the app: the scope is never closed.
  run(
    guardSharedConfig({
      codexHome: Effect.runSync(codexHomeOf(homeDir())),
      copyAppDir: appExeDir(),
      officialAppDir: officialAppDirOf(options.loaderFile),
      privateHome: Effect.runSync(privateCodexHomeOf),
    }).pipe(Effect.andThen(Effect.never), Effect.scoped),
  )
  registerSessionPreload(join(dirname(options.loaderFile), PRELOAD_FILE))
  const bridgeRun = <A, E>(effect: Effect.Effect<A, E>) =>
    Effect.runPromise(
      effect.pipe(
        Effect.tapCause((cause) =>
          Effect.logWarning("[chatgpt-mod] bridge request failed", Cause.pretty(cause)),
        ),
        // Entry point of the main-process loader: the logger layer is provided here only.
        // oxlint-disable-next-line effecttsgo/strict-effect-provide
        Effect.provide(logs),
      ),
    )
  installBridge(settings.configFile, bridgeRun)
  installNativeBridge(bridgeRun)
  onAppPage((page) => {
    run(
      injectInto(page, settings).pipe(
        Effect.catchCause((cause) =>
          Effect.logError(`[chatgpt-mod] injection failed for ${page.url}`, Cause.pretty(cause)),
        ),
      ),
    )
  })
}
