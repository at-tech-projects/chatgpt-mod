import { CONFIG_ENV, EXAMPLES_ENV, LOADER_FILE, PLUGINS_ENV } from "@chatgpt-mod/protocol"
import { Effect, FileSystem, Path, Schedule } from "effect"

import { checkDirectory, fileType } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import {
  automationCommand,
  automationPid,
  automationRoot,
  runOfProfile,
  seedFor,
} from "./automation.ts"
import { devKeychain, removeFailedAutomationKeychain } from "./keychain.ts"
import { MacCopyError, UnconfirmedRunError } from "./layout.ts"
import { createLoaderLog, launchLogs, waitForWindow } from "./loader-log.ts"
import { launchEnvironment, runningMac } from "./processes.ts"

const prepareEnvironment = (dev: boolean, official: string, automation: boolean) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const { root } = yield* Layout
    const devRoot = automation ? yield* automationRoot(root) : root
    const logs = launchLogs(root, devRoot, automation, crypto.randomUUID())
    const { env, loader } = yield* launchEnvironment(dev, official, devRoot, logs.loaderLog)
    const profileDir = env.CODEX_ELECTRON_USER_DATA_PATH
    for (const dir of [profileDir, ...(dev ? [env.CODEX_HOME, env.TMPDIR] : [])]) {
      yield* checkDirectory(dir)
      yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 })
    }
    yield* checkDirectory(env[PLUGINS_ENV])
    yield* checkDirectory(loader)
    if ((yield* fileType(loader + "/" + LOADER_FILE)) !== "File")
      return yield* new MacCopyError({ message: "Loader missing. Run bun run build and install" })
    for (const file of [env[CONFIG_ENV], ...(dev ? [env.CODEX_HOME + "/config.toml"] : [])]) {
      const type = yield* fileType(file)
      if (type !== undefined && type !== "File")
        return yield* new MacCopyError({ message: "Unsafe path: " + file })
    }
    yield* createLoaderLog(logs.loaderLog)
    if (dev)
      yield* devKeychain(devRoot, env, automation ? "automation" : "verify").pipe(
        Effect.onError(() => (automation ? removeFailedAutomationKeychain(env.HOME) : Effect.void)),
      )
    return { env, ...logs, profileDir }
  })

const spawnMac = (
  args: string[],
  env: Effect.Success<ReturnType<typeof launchEnvironment>>["env"] & { [EXAMPLES_ENV]: string },
  log: string,
  automation: boolean,
) =>
  Effect.gen(function* () {
    const cmd = automation ? automationCommand(args) : args
    const child = yield* Effect.try({
      try: () =>
        Bun.spawn(cmd, {
          env,
          cwd: automation ? env.HOME + "/Library/Keychains" : env.HOME,
          detached: true,
          stdin: "ignore",
          stdout: "ignore",
          stderr: Bun.file(log),
        }),
      catch: (error) => new MacCopyError({ message: String(error) }),
    }).pipe(
      Effect.onError(() => (automation ? removeFailedAutomationKeychain(env.HOME) : Effect.void)),
    )
    child.unref()
    return child
  })

export interface MacLaunch {
  readonly bundle: string
  readonly official: string
  readonly dev: boolean
  readonly port: number | undefined
  readonly automation: boolean
  readonly examples: boolean
  readonly seed?: string
}

/** The spawned process of a copy, as confirmCopy reads it. */
export interface SpawnedChild {
  readonly pid: number
  readonly exitCode: number | null
}

/** A prepared launch, before its copy starts. `run` names a disposable run. */
export interface PreparedCopy {
  readonly exe: string
  readonly automation: boolean
  readonly run: string | undefined
  readonly mode: string
  readonly profileDir: string
  readonly codexHome: string
  readonly seeded: Effect.Success<ReturnType<typeof seedFor>>
  readonly log: string
  readonly loaderLog: string
  readonly port: number | undefined
}

/**
 * Waits for the injection in this launch's loader log, then checks the expected process. Every
 * failure names both logs of the launch.
 */
const confirmStart = (
  child: SpawnedChild,
  exe: string,
  automation: boolean,
  loaderLog: string,
  log: string,
) =>
  Effect.gen(function* () {
    const injected = yield* waitForWindow(loaderLog).pipe(
      Effect.retry({
        times: 60,
        schedule: Schedule.spaced("500 millis"),
        while: () => child.exitCode === null,
      }),
    )
    yield* Effect.sleep("1 second")
    const pid = automation ? yield* automationPid(child.pid, exe) : child.pid
    if (!(yield* runningMac).some((p) => p.id === pid && p.exe === exe))
      return yield* new MacCopyError({ message: "Copy exited at startup" })
    return { injected, pid }
  }).pipe(
    Effect.mapError(
      ({ message }) =>
        new MacCopyError({ message: message + ". See " + loaderLog + " and " + log }),
    ),
  )

/**
 * Prepares the profile and the logs of a launch. `spawn` then starts its copy, without waiting
 * for its window.
 */
export const prepareCopy = ({
  bundle,
  official,
  dev,
  port,
  automation,
  examples,
  seed,
}: MacLaunch) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const exe = path.join(bundle, "Contents/MacOS/ChatGPT")
    if ((yield* fs.realPath(exe)) !== exe)
      return yield* new MacCopyError({ message: "Refusing a redirected executable" })
    if (automation && !dev) return yield* new MacCopyError({ message: "Automation requires --dev" })
    const { env, log, loaderLog, profileDir } = yield* prepareEnvironment(dev, official, automation)
    const seeded = yield* seedFor(seed, automation, env.CODEX_HOME)
    const args = [exe, "--user-data-dir=" + profileDir]
    if (port !== undefined)
      args.push("--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + String(port))
    const copy: PreparedCopy = {
      exe,
      automation,
      run: automation ? runOfProfile(profileDir) : undefined,
      mode: automation ? "automation" : env.CHATGPT_MOD_MODE,
      profileDir,
      codexHome: env.CODEX_HOME,
      seeded,
      log,
      loaderLog,
      port,
    }
    const spawn = spawnMac(args, { ...env, [EXAMPLES_ENV]: examples ? "1" : "0" }, log, automation)
    return { copy, spawn }
  })

/**
 * Confirms the start of a spawned copy. A disposable run whose start is not confirmed fails
 * with UnconfirmedRunError, so that the caller can stop it.
 */
export const confirmCopy = (copy: PreparedCopy, child: SpawnedChild) =>
  Effect.gen(function* () {
    const { exe, automation, run, loaderLog, log } = copy
    const confirmed = confirmStart(child, exe, automation, loaderLog, log)
    const { injected, pid } = yield* run === undefined
      ? confirmed
      : confirmed.pipe(
          Effect.mapError(({ message }) => new UnconfirmedRunError({ message, run, loaderLog })),
        )
    return {
      pid,
      exe,
      mode: copy.mode,
      profileDir: copy.profileDir,
      codexHome: copy.codexHome,
      seeded: copy.seeded,
      injected,
      log,
      loaderLog,
      port: copy.port,
    }
  })

/** A copy whose start is confirmed, as launch reports it. */
export type StartedCopy = Effect.Success<ReturnType<typeof confirmCopy>>
