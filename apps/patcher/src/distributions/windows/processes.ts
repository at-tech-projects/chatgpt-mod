import { Context, Effect, Layer, Schema } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { ProcessError } from "../../errors.ts"
import { toRows } from "./powershell.ts"

export interface AppProcess {
  readonly id: number
  readonly path: string
}

/** ChatGPT.exe processes. Callers must only stop processes returned by `processesUnder`. */
export class AppProcesses extends Context.Service<
  AppProcesses,
  {
    readonly list: Effect.Effect<ReadonlyArray<AppProcess>, ProcessError>
    /** Every process with a known executable (helpers such as node_repl.exe included). */
    readonly listAll: Effect.Effect<ReadonlyArray<AppProcess>, ProcessError>
    readonly stop: (ids: ReadonlyArray<number>) => Effect.Effect<void, ProcessError>
    /** Starts a detached process; extra environment variables are added to the current ones. */
    readonly start: (
      exe: string,
      args: ReadonlyArray<string>,
      env: Readonly<Record<string, string>>,
    ) => Effect.Effect<void, ProcessError>
  }
>()("@chatgpt-mod/patcher/AppProcesses") {}

const normalize = (path: string) => path.replaceAll("/", "\\").toLowerCase()

/** Processes whose executable lives under `root` (case-insensitive, Windows paths). */
export const processesUnder = (root: string, processes: ReadonlyArray<AppProcess>) => {
  const prefix = normalize(root).replace(/\\+$/u, "") + "\\"
  return processes.filter((process) => normalize(process.path).startsWith(prefix))
}

const ProcessRow = Schema.Struct({ Id: Schema.Int, Path: Schema.String })
const ProcessOutput = Schema.fromJsonString(Schema.Union([ProcessRow, Schema.Array(ProcessRow)]))

const parseProcessOutput = (
  output: string,
): Effect.Effect<ReadonlyArray<AppProcess>, ProcessError> =>
  output.trim() === ""
    ? Effect.succeed([])
    : Schema.decodeEffect(ProcessOutput)(output).pipe(
        Effect.map((decoded) => toRows(decoded).map((row) => ({ id: row.Id, path: row.Path }))),
        Effect.mapError((error) => new ProcessError({ message: error.message })),
      )

const quote = (arg: string) => (/[\s"]/u.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg)

const LIST = [
  "Get-Process -Name ChatGPT -ErrorAction SilentlyContinue",
  "Where-Object Path",
  "Select-Object Id, Path",
  "ConvertTo-Json -Compress",
].join(" | ")

const LIST_ALL = [
  "Get-Process",
  "Where-Object Path",
  "Select-Object Id, Path",
  "ConvertTo-Json -Compress",
].join(" | ")

const powershell = (script: string, env: Readonly<Record<string, string>> = {}) =>
  ChildProcess.make("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env,
    extendEnv: true,
  })

const toProcessError = (error: { readonly message: string }) =>
  new ProcessError({ message: error.message })

export const AppProcessesLive = Layer.effect(
  AppProcesses,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    return {
      list: spawner
        .string(powershell(LIST))
        .pipe(Effect.mapError(toProcessError), Effect.flatMap(parseProcessOutput)),
      listAll: spawner
        .string(powershell(LIST_ALL))
        .pipe(Effect.mapError(toProcessError), Effect.flatMap(parseProcessOutput)),
      stop: (ids) =>
        ids.length === 0
          ? Effect.void
          : spawner
              .exitCode(
                powershell(`Stop-Process -Id ${ids.map((id) => String(Math.trunc(id))).join(",")}`),
              )
              .pipe(Effect.asVoid, Effect.mapError(toProcessError)),
      start: (exe, args, env) =>
        spawner
          .exitCode(
            powershell(
              (env["CODEX_HOME"] === undefined
                ? ""
                : "Get-ChildItem Env: | Where-Object { $_.Name -match '^(OPENAI_|CHATGPT_API_|CODEX_(API_|AUTH_|ACCESS_|SESSION_|REFRESH_))' } | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process') }; ") +
                "Start-Process -FilePath $env:CHATGPT_MOD_EXE -ArgumentList $env:CHATGPT_MOD_ARGS",
              {
                ...env,
                CHATGPT_MOD_EXE: exe,
                CHATGPT_MOD_ARGS: args.map(quote).join(" "),
              },
            ),
          )
          .pipe(Effect.asVoid, Effect.mapError(toProcessError)),
    }
  }),
)
