import { Config, Effect, FileSystem, Option, Path } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { checkDirectory, fileType } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import { MacCopyError } from "./layout.ts"

export const automationMarker = "/.chatgpt-mod-automation"

/** Loader log of a disposable run, at the top of its folder next to the marker. */
export const automationLoaderLog = "loader.log"

/** Basename of a disposable profile folder, also the run id printed by launch. */
export const runPattern = /^chatgpt-mod-automation-[A-Za-z0-9_-]+$/u

/** Basename of a disposable profile folder from older launches, directly under the mod root. */
export const legacyRunPattern = /^automation-[A-Za-z0-9_-]+$/u

/** Run id of a disposable Chromium profile, `<temp>/<run>/home/profile`. */
export const runOfProfile = (profileDir: string) => profileDir.split("/").at(-3)

/**
 * A launch that is still preparing has a marked folder and no process yet. Another
 * disposable launch leaves such recent runs alone, their folder as well as their helpers.
 */
const recentRun = 10 * 60 * 1000

/** Whether a date is less than `recentRun` old. No date counts as recent. */
export const isRecent = (date: Date | undefined, now: number) =>
  date === undefined || now - date.getTime() < recentRun

/** Whether the marker of this run folder is less than `recentRun` old. No date counts as recent. */
export const markedRecently = (dir: string, now: number) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return isRecent(Option.getOrUndefined((yield* fs.stat(dir + automationMarker)).mtime), now)
  })

/** Canonical folder where automationRoot creates disposable profiles. */
export const automationTemp = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.realPath(yield* Config.String("TMPDIR").pipe(Config.withDefault("/tmp")))
})

const profileFlag = " --user-data-dir="

/**
 * Whether a `ps` command line passes `--user-data-dir=<dir>/home/profile` as a whole argument.
 * Arguments are joined by spaces, so the value must end the line or be followed by a space.
 */
export const usesProfile = (args: string, dir: string) => {
  const needle = profileFlag + dir + "/home/profile"
  for (let at = args.indexOf(needle); at !== -1; at = args.indexOf(needle, at + 1)) {
    const next = args[at + needle.length]
    if (next === undefined || next === " ") return true
  }
  return false
}

/**
 * The run that owns a copy's command line: its only `--user-data-dir` argument names
 * `<temp>/<run>/home/profile`. Any other shape, including several such arguments, owns no run.
 */
export const automationRun = (temp: string, args: string) => {
  const first = args.indexOf(profileFlag)
  if (first === -1 || args.includes(profileFlag, first + 1)) return
  const prefix = profileFlag + temp + "/"
  if (!args.startsWith(prefix, first)) return
  const rest = args.slice(first + prefix.length)
  const end = rest.indexOf("/")
  if (end === -1) return
  const run = rest.slice(0, end)
  if (!runPattern.test(run) || !usesProfile(args, temp + "/" + run)) return
  return run
}

export const automationRoot = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const dir = yield* fs.realPath(
      yield* fs.makeTempDirectory({ prefix: "chatgpt-mod-automation-" }),
    )
    yield* fs.writeFileString(dir + automationMarker, root, { flag: "wx", mode: 0o600 })
    return dir
  })

// Security.framework creates and unlocks an empty keychain for this run only.
// Generate the password inside the helper. No password crosses the process boundary.
export const createTemporaryKeychain = `import Security
umask(0o077)
var secret = [UInt8](repeating: 0, count: 32)
guard SecRandomCopyBytes(kSecRandomDefault, secret.count, &secret) == errSecSuccess else { exit(1) }
var keychain: SecKeychain?
let path = String(cString: getenv("HOME")) + "/Library/Keychains/ChatGPT Mods.keychain"
let code = secret.withUnsafeBytes { bytes in
    SecKeychainCreate(path, UInt32(bytes.count), bytes.baseAddress, false, nil, &keychain)
}
guard code == errSecSuccess, let keychain = keychain else { exit(2) }
var status: SecKeychainStatus = 0
guard SecKeychainGetStatus(keychain, &status) == errSecSuccess, status & 1 != 0 else { exit(3) }`

// Keep the shell's working directory pinned to the checked, fresh Keychains
// directory. Only its foreground child changes directory. No password, shell
// interpolation of caller-supplied paths, or keychain search list mutation.
export const automationCommand = (args: string[]) => [
  "/bin/sh",
  "-c",
  `case "$HOME" in
  */chatgpt-mod-automation-*/home) ;;
  *) exit 1 ;;
esac
[ "$PWD" = "$HOME/Library/Keychains" ] && [ "$HOME" = "$CFFIXED_USER_HOME" ] || exit 1
trap '/bin/rm -f "ChatGPT Mods.keychain-db"' EXIT
(cd "$HOME" && exec "$@")
exit $?`,
  "chatgpt-mod-automation",
  ...args,
]

export const automationPid = (parent: number, exe: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const listing = yield* spawner.string(
      ChildProcess.make("/bin/ps", ["-ww", "-axo", "ppid=,pid=,comm="]),
    )
    for (const line of listing.split("\n")) {
      const match = /^\s*(\d+)\s+(\d+)\s+(.+)$/u.exec(line)
      if (Number(match?.[1]) === parent && match?.[3] === exe) return Number(match[2])
    }
    return yield* new MacCopyError({ message: "Automation child exited at startup" })
  })

const refuse = (message: string) => new MacCopyError({ message })

/**
 * Copies the regular files at the top of `seed` into the fresh Codex home of a disposable
 * profile, for instance a config.toml, a model catalog and an auth.json made for tests. The
 * official Codex home is never read (docs/adr/0024). Hidden files are copied too, for instance
 * the app's .codex-global-state.sqlite, except the Finder's .DS_Store and ._ files. A link, a
 * folder or a non-empty target refuses the whole seed before any copy.
 */
export const seedCodexHome = (folder: string, codexHome: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { codexConfigFile } = yield* Layout
    const seed = path.resolve(folder)
    yield* checkDirectory(seed).pipe(Effect.mapError(() => refuse("Unsafe seed folder")))
    if ((yield* fileType(seed)) !== "Directory") return yield* refuse("Seed folder not found")
    const source = yield* fs.realPath(seed)
    const shared = path.dirname(codexConfigFile)
    const official = yield* fs.realPath(shared).pipe(Effect.orElseSucceed(() => shared))
    if (source === official)
      return yield* refuse("Refusing to seed from the Codex home shared with the official app")
    if ((yield* fs.readDirectory(codexHome)).length > 0)
      return yield* refuse("The disposable Codex home is not empty")
    const entries = yield* fs.readDirectory(source)
    const names = entries
      .filter((name) => name !== ".DS_Store" && !name.startsWith("._"))
      .toSorted()
    for (const name of names)
      if ((yield* fileType(path.join(source, name))) !== "File")
        return yield* refuse("Seed folder may only contain regular files: " + name)
    for (const name of names) {
      const bytes = yield* fs.readFile(path.join(source, name))
      yield* fs.writeFile(path.join(codexHome, name), bytes, { flag: "wx", mode: 0o600 })
    }
    return names
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(refuse("Seed failed: " + error.message)),
    ),
  )

/** Seeds only a fresh disposable home. A persistent profile keeps its own configuration. */
export const seedFor = (seed: string | undefined, automation: boolean, codexHome: string) =>
  seed === undefined
    ? Effect.void
    : automation
      ? seedCodexHome(seed, codexHome)
      : Effect.fail(refuse("--seed requires --automation"))
