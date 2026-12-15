import {
  CONFIG_ENV,
  EXAMPLES_ENV,
  LOADER_ENV,
  LOADER_FILE,
  LOADER_LOG_ENV,
  OFFICIAL_APP_ENV,
  PLUGINS_ENV,
  PRIVATE_CODEX_HOME_ENV,
} from "@chatgpt-mod/protocol"
import { Config, Effect, FileSystem, Path, Schedule } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { checkDirectory, fileType } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import { automationCommand, automationPid, automationRoot, seedFor } from "./automation.ts"
import { devKeychain, removeFailedAutomationKeychain } from "./keychain.ts"
import { bundleName, MacCopyError } from "./layout.ts"
import { createLoaderLog, launchLogs, waitForWindow } from "./loader-log.ts"

export const macCommand = (file: string, args: string[]) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const code = yield* spawner.exitCode(ChildProcess.make(file, args, { stderr: "inherit" }))
    if (Number(code) !== 0)
      return yield* new MacCopyError({ message: file + " failed (" + String(code) + ")" })
  })

export const copyProcesses = (root: string, listing: string) =>
  listing.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(.+)$/u.exec(line)
    const exe = match?.[2]
    if (exe === undefined || !exe.startsWith(root + "/")) return []
    const [folder] = exe.slice(root.length + 1).split("/")
    if (
      folder === undefined ||
      !/^app-[a-f0-9]{64}$/u.test(folder) ||
      exe !== root + "/" + folder + "/" + bundleName + "/Contents/MacOS/ChatGPT"
    )
      return []
    const id = Number(match?.[1])
    return Number.isSafeInteger(id) && id > 1 ? [{ id, exe }] : []
  })

const runningMac = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const { root } = yield* Layout
  const listing = yield* spawner.string(ChildProcess.make("/bin/ps", ["-ww", "-axo", "pid=,comm="]))
  return copyProcesses(root, listing)
})

export const requireStopped = Effect.gen(function* () {
  if ((yield* runningMac).length > 0)
    return yield* new MacCopyError({ message: "Run chatgpt-mod stop first" })
})

export const stopMac = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const stopped: number[] = []
  for (const { id, exe } of yield* runningMac) {
    if ((yield* fs.realPath(exe)) !== exe)
      return yield* new MacCopyError({ message: "Refusing a redirected executable" })
    if (!(yield* runningMac).some((p) => p.id === id && p.exe === exe)) continue
    yield* macCommand("/bin/kill", ["-TERM", String(id)])
    stopped.push(id)
  }
  yield* requireStopped.pipe(Effect.retry({ times: 40, schedule: Schedule.spaced("200 millis") }))
  return { stopped }
})

export const macEnvironment = (root: string, user: string) => ({
  CHATGPT_MOD_MODE: "development",
  HOME: root + "/home",
  CFFIXED_USER_HOME: root + "/home",
  CODEX_HOME: root + "/home/.codex",
  CODEX_SQLITE_HOME: root + "/home/.codex",
  // The official app never reads this config.toml: nothing to hand back to it (docs/adr/0024).
  [PRIVATE_CODEX_HOME_ENV]: "1",
  CODEX_ELECTRON_USER_DATA_PATH: root + "/home/profile",
  TMPDIR: root + "/tmp/",
  PATH: "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin",
  USER: user,
  LOGNAME: user,
  SHELL: "/bin/zsh",
  LANG: "en_US.UTF-8",
  [PLUGINS_ENV]: root + "/plugins",
  [CONFIG_ENV]: root + "/home/config.json",
})

export const macUserEnvironment = (
  root: string,
  home: string,
  codexHome: string,
  official: string,
) => ({
  CHATGPT_MOD_MODE: "production",
  HOME: home,
  CODEX_HOME: codexHome,
  CODEX_ELECTRON_USER_DATA_PATH: root + "/user-profile",
  [OFFICIAL_APP_ENV]: official,
  [PLUGINS_ENV]: root + "/plugins",
  [CONFIG_ENV]: root + "/config.json",
})

export const setupDevKeychain = Effect.gen(function* () {
  const { root } = yield* Layout
  const env = macEnvironment(root, yield* Config.String("USER"))
  yield* checkDirectory(env.TMPDIR)
  yield* (yield* FileSystem.FileSystem).makeDirectory(env.TMPDIR, { recursive: true, mode: 0o700 })
  return yield* devKeychain(root, env, "create")
})

export const launchEnvironment = (
  dev: boolean,
  official: string,
  devRoot: string,
  loaderLog: string,
) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const { root, codexConfigFile, loaderDir, distLoaderDir, distPluginsDir } = yield* Layout
    const user = yield* Config.String("USER")
    const env = dev
      ? {
          ...macEnvironment(devRoot, user),
          [LOADER_ENV]: distLoaderDir + "/" + LOADER_FILE,
          [PLUGINS_ENV]: distPluginsDir,
          [LOADER_LOG_ENV]: loaderLog,
        }
      : {
          ...macUserEnvironment(
            root,
            yield* Config.String("HOME"),
            path.dirname(codexConfigFile),
            official,
          ),
          USER: user,
          LOGNAME: user,
          PATH: yield* Config.String("PATH"),
          TMPDIR: yield* Config.String("TMPDIR").pipe(Config.withDefault("/tmp/")),
          SHELL: yield* Config.String("SHELL").pipe(Config.withDefault("/bin/zsh")),
          LANG: yield* Config.String("LANG").pipe(Config.withDefault("en_US.UTF-8")),
          [LOADER_LOG_ENV]: loaderLog,
        }
    return { env, loader: dev ? distLoaderDir : loaderDir }
  })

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

interface MacLaunch {
  readonly bundle: string
  readonly official: string
  readonly dev: boolean
  readonly port: number | undefined
  readonly automation: boolean
  readonly examples: boolean
  readonly seed?: string
}
export const startMac = ({ bundle, official, dev, port, automation, examples, seed }: MacLaunch) =>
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
    const child = yield* spawnMac(
      args,
      { ...env, [EXAMPLES_ENV]: examples ? "1" : "0" },
      log,
      automation,
    )
    const injected = yield* waitForWindow(loaderLog, log).pipe(
      Effect.retry({
        times: 60,
        schedule: Schedule.spaced("500 millis"),
        while: () => child.exitCode === null,
      }),
    )
    yield* Effect.sleep("1 second")
    const pid = automation ? yield* automationPid(child.pid, exe) : child.pid
    if (!(yield* runningMac).some((p) => p.id === pid && p.exe === exe))
      return yield* new MacCopyError({ message: "Copy exited at startup. See " + log })
    return {
      pid,
      exe,
      mode: automation ? "automation" : env.CHATGPT_MOD_MODE,
      profileDir,
      codexHome: env.CODEX_HOME,
      seeded,
      injected,
      log,
      loaderLog,
      port,
    }
  })
