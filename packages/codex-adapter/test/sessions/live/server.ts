// oxlint-disable-next-line import/no-nodejs-modules -- Bun exposes disposable test directories only through its fs API.
import { mkdir, mkdtempDisposable, realpath } from "node:fs/promises"

import { type AppServer, AppServerError } from "@chatgpt-mod/sdk"
import { Deferred, Effect, Option, Schedule, Schema, Stream } from "effect"

import { listenerSet } from "../../../src/traffic/channel.ts"
import { localProvider } from "./provider.ts"

export const enabled =
  Bun.env["CHATGPT_MOD_SESSION_LIVE"] === "1" &&
  Bun.env["npm_lifecycle_event"] === "test:session-live"

// Limit cold module discovery to the system cmdlets in the disposable Desktop 5.1 job.
// The production hook, its deadline and the empty module analysis cache stay unchanged.
const systemRoot = Bun.env["SystemRoot"]
const desktopModules =
  Bun.env["CHATGPT_MOD_SESSION_POWERSHELL"] === "Desktop" && systemRoot !== undefined
    ? { PSModulePath: systemRoot + String.raw`\System32\WindowsPowerShell\v1.0\Modules` }
    : {}

const environment = (home: string, codexHome: string) => ({
  PATH: Bun.env["PATH"],
  SystemRoot: systemRoot,
  ...desktopModules,
  CODEX_HOME: codexHome,
  HOME: home,
  USERPROFILE: home,
  APPDATA: home,
  LOCALAPPDATA: home,
  TMP: home,
  TEMP: home,
  TMPDIR: home,
  XDG_CONFIG_HOME: home,
  XDG_DATA_HOME: home,
  XDG_CACHE_HOME: home,
  HTTP_PROXY: "http://127.0.0.1:1",
  HTTPS_PROXY: "http://127.0.0.1:1",
  ALL_PROXY: "http://127.0.0.1:1",
  NO_PROXY: "127.0.0.1",
})

/**
 * How the CLI reaches the local provider. `custom` declares a provider of its own. `openai` keeps
 * the built-in provider and redirects it with openai_base_url, like opencodex.
 */
export type Route = "custom" | "openai"
const routeConfig = (route: Route, url: string) =>
  route === "custom"
    ? [
        'model_provider="offline"',
        `model_providers.offline={ name="offline", base_url="${url}", wire_api="responses" }`,
      ]
    : [`openai_base_url="${url}"`]

const startCli = (
  executable: string,
  home: string,
  cwd: string,
  url: string,
  codexHome: string,
  route: Route,
) =>
  Bun.spawn({
    cmd: [
      executable,
      "app-server",
      "--listen",
      "stdio://",
      ...routeConfig(route, url).flatMap((entry) => ["-c", entry]),
      "-c",
      'model="offline"',
      "-c",
      'sandbox_mode="read-only"',
      "-c",
      "check_for_update_on_startup=false",
      "-c",
      "analytics.enabled=false",
      "-c",
      "feedback.enabled=false",
    ],
    env: environment(home, codexHome),
    cwd,
    windowsHide: true,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
  })
type Cli = ReturnType<typeof startCli>

const stopCli = (cli: Cli) =>
  Effect.gen(function* () {
    const exit = Effect.promise(() => cli.exited)
    yield* Effect.tryPromise(() => Promise.resolve(cli.stdin.end())).pipe(Effect.ignore)
    yield* exit.pipe(Effect.timeoutOption("2 seconds"))
    if (cli.exitCode === null) {
      cli.kill()
      yield* exit
    }
  })

const decode = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      id: Schema.optionalKey(Schema.Union([Schema.Int, Schema.String])),
      method: Schema.optionalKey(Schema.String),
      params: Schema.optionalKey(Schema.Unknown),
      result: Schema.optionalKey(Schema.Unknown),
      error: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
    }),
  ),
)

const error = (method: string, message: string) => new AppServerError({ method, message })

// A failed hook blocks the call with a generic message. Its output explains the failure. With
// onFailure "block", the run may report "blocked" and carry the cause as an error entry.
const failedHook = Schema.decodeUnknownOption(
  Schema.Struct({
    run: Schema.Struct({
      status: Schema.String,
      durationMs: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
      statusMessage: Schema.optionalKey(Schema.NullOr(Schema.String)),
      entries: Schema.Array(Schema.Struct({ kind: Schema.String, text: Schema.String })),
    }),
  }),
)
const reportFailedHook = (params: unknown) => {
  const failed = failedHook(params)
  if (Option.isNone(failed)) return
  const { status, durationMs, statusMessage, entries } = failed.value.run
  if (status !== "failed" && entries.every((entry) => entry.kind !== "error")) return
  const output = entries.map((entry) => entry.kind + ": " + entry.text).join(" | ")
  Effect.runSync(
    Effect.logWarning(
      `Hook ${status} after ${durationMs ?? "?"} ms: ${statusMessage ?? ""} ${output}`,
    ),
  )
}
const send = (cli: Cli, message: unknown) =>
  Effect.tryPromise({
    try: async () => {
      await cli.stdin.write(JSON.stringify(message) + "\n")
      await cli.stdin.flush()
    },
    catch: () => error("stdio", "Cannot write to the test CLI"),
  })

const transport = (cli: Cli) => {
  const events = listenerSet()
  const pending = new Map<number, Deferred.Deferred<unknown, AppServerError>>()
  let sequence = 0
  const request = (method: string, params: unknown) =>
    Effect.gen(function* () {
      const id = ++sequence
      const reply = yield* Deferred.make<unknown, AppServerError>()
      pending.set(id, reply)
      return yield* send(cli, { id, method, params }).pipe(
        Effect.andThen(Deferred.await(reply)),
        Effect.timeoutOrElse({
          duration: "10 seconds",
          orElse: () => Effect.fail(error(method, "No reply")),
        }),
        Effect.ensuring(Effect.sync(() => pending.delete(id))),
      )
    })
  const receive = (line: string) =>
    Effect.gen(function* () {
      const parsed = decode(line)
      if (Option.isNone(parsed)) return yield* error("stdio", "Malformed CLI message")
      const msg = parsed.value
      if (msg.method !== undefined) {
        if (msg.id === undefined) events.notify(msg.method, msg.params)
        else
          yield* send(cli, { id: msg.id, error: { code: -32601, message: "Unsupported in test" } })
        return
      }
      const reply = typeof msg.id === "number" ? pending.get(msg.id) : undefined
      if (reply === undefined) return
      if (msg.error === undefined) yield* Deferred.succeed(reply, msg.result)
      else yield* Deferred.fail(reply, error("stdio", msg.error.message))
    })
  const server: AppServer["Service"] = {
    request,
    notifications: (method, notify) =>
      events.add((name, params) => {
        if (name === method) notify(params)
      }),
    interceptRequests: () => Effect.die("No request interception in the CLI test"),
  }
  return { server, receive }
}

const resolveExecutable = Effect.gen(function* () {
  if (!enabled) return yield* error("launch", "Use bun run test:session-live")
  const configured = Bun.env["CHATGPT_MOD_SESSION_BINARY"]
  const executable = configured ?? Bun.which("codex.exe") ?? Bun.which("codex")
  if (executable === null || /WindowsApps|\.(cmd|bat|ps1)$/iu.test(executable)) {
    return yield* error("launch", "A standalone Codex CLI is required on PATH")
  }
  return executable
})

export const liveProfile = Effect.gen(function* () {
  const executable = yield* resolveExecutable
  const tmp = Bun.env["TEMP"] ?? Bun.env["TMP"] ?? Bun.env["TMPDIR"]
  if (tmp === undefined || !/^(?:[a-z]:[\\/]|\/(?!\/))/iu.test(tmp)) {
    return yield* error("launch", "Set a local temporary directory")
  }
  const directory = yield* Effect.acquireRelease(
    Effect.tryPromise(() => mkdtempDisposable(`${tmp}/chatgpt-mod-session-`)),
    // Windows can briefly retain directory handles after the CLI has exited.
    (dir) =>
      Effect.tryPromise(() => dir.remove()).pipe(
        Effect.retry({ times: 80, schedule: Schedule.spaced("150 millis") }),
        Effect.orDie,
      ),
  )
  // The CLI reports canonical paths. Resolve macOS /var before deriving the agent scope.
  const home = yield* Effect.tryPromise(() => realpath(directory.path))
  const cwd = `${home}/project`
  yield* Effect.tryPromise(() => mkdir(cwd))
  const worktree = yield* Effect.tryPromise(async () => {
    const target = `${home}/worktree`
    await mkdir(target)
    return realpath(target)
  })
  const provider = yield* localProvider
  return { executable, home, cwd, worktree, provider }
})

export const connectProfile = ({
  executable,
  home,
  cwd,
  worktree,
  provider,
  codexHome = home,
  route = "custom",
}: Effect.Success<typeof liveProfile> & { codexHome?: string; route?: Route }) =>
  Effect.gen(function* () {
    // The built-in provider needs credentials. This key only ever reaches the local provider.
    if (route === "openai")
      yield* Effect.promise(() =>
        Bun.write(`${codexHome}/auth.json`, JSON.stringify({ OPENAI_API_KEY: "sk-local-test" })),
      )
    const cli = yield* Effect.acquireRelease(
      Effect.sync(() => startCli(executable, home, cwd, provider.url, codexHome, route)),
      stopCli,
    )
    const { server, receive } = transport(cli)
    const reader = Stream.fromReadableStream({
      evaluate: () => cli.stdout,
      onError: () => error("stdio", "Cannot read the test CLI"),
    }).pipe(Stream.decodeText, Stream.splitLines, Stream.runForEach(receive))
    yield* Effect.forkScoped(reader)
    yield* server.notifications("hook/completed", reportFailedHook)
    const response = yield* server.request("initialize", {
      clientInfo: { name: "codex_mod_compat", title: "Session verification", version: "0.1.0" },
      capabilities: { experimentalApi: true },
    })
    const identity = yield* Schema.decodeUnknownEffect(Schema.Struct({ userAgent: Schema.String }))(
      response,
    )
    yield* send(cli, { method: "initialized" })
    return { server, cwd, worktree, provider, version: identity.userAgent.split(" ")[0] }
  })

export const liveServer = Effect.flatMap(liveProfile, connectProfile)
