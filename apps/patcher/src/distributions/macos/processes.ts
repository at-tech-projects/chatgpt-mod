import {
  CONFIG_ENV,
  LOADER_ENV,
  LOADER_FILE,
  LOADER_LOG_ENV,
  OFFICIAL_APP_ENV,
  PLUGINS_ENV,
  PRIVATE_CODEX_HOME_ENV,
} from "@chatgpt-mod/protocol"
import { Config, Effect, FileSystem, Path, Schedule } from "effect"
import type { Duration } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { checkDirectory } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import { devKeychain } from "./keychain.ts"
import { bundleName, MacCopyError } from "./layout.ts"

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

export const runningMac = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const { root } = yield* Layout
  const listing = yield* spawner.string(ChildProcess.make("/bin/ps", ["-ww", "-axo", "pid=,comm="]))
  return copyProcesses(root, listing)
})

export const requireStopped = Effect.gen(function* () {
  if ((yield* runningMac).length > 0)
    return yield* new MacCopyError({ message: "Run chatgpt-mod stop first" })
})

/**
 * Checks every 200 ms until `limit` has elapsed since the first retry. Bounded by time, whatever
 * the time a check takes, so that a caller can size the grace it gives a stop
 * (docs/specs/patcher.md). The last check may end up to one spacing and one check later.
 */
export const pollFor = (limit: Duration.Input) =>
  Schedule.spaced("200 millis").pipe(Schedule.upTo({ duration: limit }))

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
  yield* requireStopped.pipe(Effect.retry({ schedule: pollFor("8 seconds") }))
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
