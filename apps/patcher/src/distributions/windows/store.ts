import { Context, Effect, Layer, Schema } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { StoreAppNotFoundError } from "../../errors.ts"
import { toRows } from "./powershell.ts"

export interface StoreInstall {
  readonly version: string
  /** MSIX install location (read-only, under C:/Program Files/WindowsApps). */
  readonly location: string
}

/** The official Microsoft Store package, detected with Get-AppxPackage. Never modified. */
export class StoreApp extends Context.Service<
  StoreApp,
  { readonly detect: Effect.Effect<StoreInstall, StoreAppNotFoundError> }
>()("@chatgpt-mod/patcher/StoreApp") {}

const AppxPackage = Schema.Struct({ Version: Schema.String, InstallLocation: Schema.String })
const AppxOutput = Schema.fromJsonString(Schema.Union([AppxPackage, Schema.Array(AppxPackage)]))

/** Parses `Get-AppxPackage | Select-Object Version, InstallLocation | ConvertTo-Json`. */
const parseAppxOutput = (output: string) =>
  Schema.decodeEffect(AppxOutput)(output).pipe(
    Effect.flatMap((decoded) => {
      const [first] = toRows(decoded)
      return first === undefined
        ? Effect.fail(new StoreAppNotFoundError({ message: "OpenAI.Codex is not installed" }))
        : Effect.succeed<StoreInstall>({ version: first.Version, location: first.InstallLocation })
    }),
    Effect.catchTag("SchemaError", () =>
      Effect.fail(new StoreAppNotFoundError({ message: "OpenAI.Codex is not installed" })),
    ),
  )

const DETECT = [
  "Get-AppxPackage -Name OpenAI.Codex",
  "Select-Object Version, InstallLocation",
  "ConvertTo-Json -Compress",
].join(" | ")

export const StoreAppLive = Layer.effect(
  StoreApp,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const command = ChildProcess.make("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      DETECT,
    ])
    return {
      detect: spawner.string(command).pipe(
        Effect.mapError((error) => new StoreAppNotFoundError({ message: error.message })),
        Effect.flatMap(parseAppxOutput),
      ),
    }
  }),
)
