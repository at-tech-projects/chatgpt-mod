import { Effect, type Option } from "effect"

import { DOCTOR_PORT, doctor } from "./doctor.ts"
import { currentInstall, startCopy, withWindowsProfile } from "./start.ts"

export interface LaunchOptions {
  readonly debugPort: Option.Option<number>
  /** Load the loader and plugins straight from this repository's dist/ (for `bun run dev`). */
  readonly dev: boolean
  readonly examples?: boolean
  /** Check a new Codex build (`doctor`) before starting it, after an install or a repatch. */
  readonly doctor: boolean
}

/**
 * Starts the patched copy with its own profile (never the official app), repatching first when
 * the Store app changed. A new build is checked first: the report says what the core supports
 * and which profile to update; a failing check never prevents the launch.
 */
export const launch = (options: LaunchOptions) =>
  Effect.gen(function* () {
    const { manifest, installed } = yield* currentInstall
    if (installed && options.doctor) {
      yield* doctor({
        port: DOCTOR_PORT,
        attach: false,
        dev: options.dev,
        examples: options.examples,
        fidelity: false,
      }).pipe(
        Effect.tap((report) => Effect.logInfo(report.summary.join("\n"))),
        Effect.catch((error) => Effect.logWarning(`doctor failed: ${error.message}`)),
      )
    }
    return yield* startCopy(manifest, options)
  }).pipe(withWindowsProfile(options.dev))
