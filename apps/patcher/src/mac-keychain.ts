import { Effect, FileSystem, Option } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { createTemporaryKeychain } from "./mac-automation.ts"
import { MacCopyError } from "./mac-layout.ts"
import { checkDirectory, fileType } from "./registry/files.ts"

// Apple Security's file-based keychain preferences. Only create this file inside
// the disposable HOME. Never call security default-keychain -s or list-keychains -s.
const name = "ChatGPT Mods.keychain"
export const removeFailedAutomationKeychain = (home: string) =>
  Effect.gen(function* () {
    if (!/\/chatgpt-mod-automation-[a-zA-Z0-9_-]+\/home$/u.test(home)) return
    const dir = home + "/Library/Keychains"
    yield* checkDirectory(dir)
    const file = dir + "/" + name + "-db"
    if ((yield* fileType(file)) === "File") yield* (yield* FileSystem.FileSystem).remove(file)
  }).pipe(Effect.catch((error) => Effect.logWarning(error.message)))

const entry = `<array><dict>
<key>DbName</key><string>~/Library/Keychains/${name}</string>
<key>GUID</key><string>{87191ca3-0fc9-11d4-849a-000502b52122}</string>
<key>SubserviceType</key><integer>6</integer>
</dict></array>`
const preferences = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
<key>DefaultKeychain</key>
${entry}
<key>DLDBSearchList</key>
${entry}
</dict>
</plist>`

export const privateKeychainSelected = (expected: string, selected: string, search: string) =>
  selected.trim() === JSON.stringify(expected) && search.trim() === JSON.stringify(expected)

const regular = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const info = yield* fs.lstat(file)
    if (
      info.type !== "File" ||
      Option.getOrUndefined(info.nlink) !== 1n ||
      (yield* fs.realPath(file)) !== file ||
      info.size === 0n
    )
      return yield* new MacCopyError({ message: "Invalid private keychain path: " + file })
  })

const createDatabase = (
  env: Record<string, string>,
  home: string,
  file: string,
  automation: boolean,
) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const command = automation
      ? ChildProcess.make("/usr/bin/swift", ["-suppress-warnings", "-e", createTemporaryKeychain], {
          env,
          cwd: home,
          extendEnv: false,
          stderr: "inherit",
        })
      : ChildProcess.make("/usr/bin/security", ["create-keychain", "-P", file], {
          env,
          cwd: home,
          extendEnv: false,
        })
    const code = yield* spawner.exitCode(command)
    if (Number(code) !== 0)
      return yield* new MacCopyError({ message: "Keychain creation cancelled or failed" })
  })

const validateState = (
  missing: boolean,
  unconfigured: boolean,
  action: "verify" | "automation" | "create",
) =>
  Effect.gen(function* () {
    if (action === "verify" && (missing || unconfigured))
      return yield* new MacCopyError({
        message: "Run chatgpt-mod dev-keychain before launch --dev",
      })
    if (action === "automation" && (!missing || !unconfigured))
      return yield* new MacCopyError({ message: "Automation requires an empty development home" })
  })

export const devKeychain = (
  root: string,
  env: Record<string, string>,
  action: "create" | "verify" | "automation",
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const create = action !== "verify"
    const home = root + "/home"
    if (env["HOME"] !== home || env["CFFIXED_USER_HOME"] !== home)
      return yield* new MacCopyError({ message: "Missing development home" })
    const keys = home + "/Library/Keychains"
    const prefs = home + "/Library/Preferences"
    const file = keys + "/" + name
    const database = file + "-db"
    const plist = prefs + "/com.apple.security.plist"
    const security = (args: string[]) =>
      ChildProcess.make("/usr/bin/security", args, { env, cwd: home, extendEnv: false })
    const query = (verb: string) => spawner.string(security([verb, "-d", "user"]))
    for (const dir of [keys, prefs]) {
      yield* checkDirectory(dir)
      if (create) yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 })
    }
    const missing = (yield* fileType(database)) === undefined
    const unconfigured = (yield* fileType(plist)) === undefined
    if ((yield* fileType(file)) !== undefined)
      return yield* new MacCopyError({ message: "Unexpected legacy keychain in development home" })
    yield* validateState(missing, unconfigured, action)
    if (missing) {
      if (!unconfigured || (yield* query("list-keychains")).trim() !== "")
        return yield* new MacCopyError({
          message: "Refusing to replace existing keychain settings",
        })
      yield* createDatabase(env, home, file, action === "automation")
    }
    yield* regular(database)
    if (unconfigured && (yield* fileType(plist)) === undefined)
      yield* fs.writeFileString(plist, preferences + "\n", { flag: "wx", mode: 0o600 })
    yield* regular(plist)
    const selected = yield* query("default-keychain")
    const search = yield* query("list-keychains")
    if (!privateKeychainSelected(database, selected, search))
      return yield* new MacCopyError({ message: "Development keychain is not isolated" })
    return database
  })
