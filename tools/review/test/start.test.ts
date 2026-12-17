import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem } from "effect"

import { start } from "../src/server/start.ts"
import { storage } from "../src/server/storage.ts"

test("a concurrent refresh cannot replace the report during startup", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dir = yield* fs.makeTempDirectoryScoped({
        directory: import.meta.dir,
        prefix: "atelier-",
      })
      const report = Bun.file(dir + "/tests.json")
      const refresh = async () => {
        await Bun.write(report, "replacement")
        throw new Error("Unprotected refresh")
      }
      const load = async () => {
        await Bun.write(report, "original")
        expect(await start(0, dir, refresh).catch(String)).toContain("Cannot lock")
        throw new Error("Stopped after refresh check")
      }
      const result = yield* Effect.promise(() => start(0, dir, load).catch(String))
      expect(result).toContain("Stopped after refresh check")
      expect(yield* fs.readFileString(dir + "/tests.json")).toBe("original")
      storage(dir + "/reviews.sqlite").close()
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ))
