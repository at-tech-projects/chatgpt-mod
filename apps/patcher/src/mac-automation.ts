import { Effect, FileSystem } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { MacCopyError } from "./mac-layout.ts"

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
