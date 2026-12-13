import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { automationCommand } from "../../src/distributions/macos/automation.ts"
test.skipIf(navigator.platform !== "MacIntel")(
  "automation removes only its disposable database on child failure",
  async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const base = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-automation-" }),
        )
        const home = base + "/home"
        const keys = home + "/Library/Keychains"
        yield* fs.makeDirectory(keys, { recursive: true })
        const db = keys + "/ChatGPT Mods.keychain-db"
        const other = keys + "/other.keychain-db"
        yield* fs.writeFileString(db, "fake")
        yield* fs.writeFileString(other, "untouched")
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const [, ...args] = automationCommand(["/bin/sh", "-c", "exit 17"])
        const run = (fixed: string) =>
          spawner.exitCode(
            ChildProcess.make("/bin/sh", args, {
              cwd: keys,
              env: { HOME: home, CFFIXED_USER_HOME: fixed },
              extendEnv: false,
            }),
          )
        expect(Number(yield* run(base))).toBe(1)
        expect(yield* fs.exists(db)).toBe(true)
        expect(Number(yield* run(home))).toBe(17)
        expect(yield* fs.exists(db)).toBe(false)
        expect(yield* fs.readFileString(other)).toBe("untouched")
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    )
  },
)
