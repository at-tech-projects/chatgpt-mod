import { CdpError, evaluate } from "@chatgpt-mod/cdp"
import { Context, Effect, Layer, Schedule } from "effect"
import { HttpClient } from "effect/http"

import { DoctorError } from "../errors.ts"

/** The renderer host of a running copy, reached over its debugging port. */
export class AppProbe extends Context.Service<
  AppProbe,
  {
    /** Waits until the core of the main window has registered its probes. */
    readonly ready: (port: number) => Effect.Effect<void, DoctorError>
    /** Runs one probe of the core (`__chatgptMod.probe(name)`) and returns its report. */
    readonly run: (port: number, probe: string) => Effect.Effect<unknown, DoctorError>
    /** `__chatgptMod.diagnostics()` of the main window. */
    readonly diagnostics: (port: number) => Effect.Effect<unknown, DoctorError>
  }
>()("@chatgpt-mod/patcher/AppProbe") {}

const READY = "globalThis.__chatgptMod?.diagnostics?.().probes?.includes('conformance') === true"
const POLLS = 90

const toDoctorError = (error: { readonly message: string }) =>
  new DoctorError({ message: error.message })

export const AppProbeLive = Layer.effect(
  AppProbe,
  Effect.gen(function* () {
    const http = yield* HttpClient.HttpClient
    const run = (port: number, expression: string) =>
      evaluate(port, expression).pipe(Effect.provideService(HttpClient.HttpClient, http))
    return {
      ready: (port) =>
        run(port, READY).pipe(
          Effect.flatMap((ready) =>
            ready === true ? Effect.void : Effect.fail(new CdpError({ message: "core not ready" })),
          ),
          Effect.retry({ schedule: Schedule.spaced("1 second"), times: POLLS }),
          Effect.mapError(
            (error) =>
              new DoctorError({ message: `copy not ready on port ${port}: ${error.message}` }),
          ),
        ),
      run: (port, probe) =>
        run(port, `globalThis.__chatgptMod.probe(${JSON.stringify(probe)})`).pipe(
          Effect.mapError(toDoctorError),
        ),
      diagnostics: (port) =>
        run(port, "globalThis.__chatgptMod.diagnostics()").pipe(Effect.mapError(toDoctorError)),
    }
  }),
)
