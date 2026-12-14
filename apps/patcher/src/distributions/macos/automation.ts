import { Effect, FileSystem, Path } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { checkDirectory, fileType } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import { MacCopyError } from "./layout.ts"

export const automationMarker = "/.chatgpt-mod-automation"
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
