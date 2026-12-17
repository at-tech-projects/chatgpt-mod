import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem } from "effect"

import { capture } from "../src/server/refresh.ts"

test("failed refresh discards temporary screenshots and preserves the published report", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dir = yield* fs.makeTempDirectoryScoped({
        directory: import.meta.dir,
        prefix: "atelier-",
      })
      yield* fs.writeFileString(dir + "/tests.json", "original")
      for (const writesReport of [true, false]) {
        const run = async (pending: string) => {
          if (writesReport)
            await Bun.write(pending, JSON.stringify({ attachments: [{ body: "cG5n" }] }))
          return 1
        }
        const result = yield* Effect.promise(() => capture(dir, run).catch(String))
        expect(result).toContain("Component tests failed")
        expect(yield* fs.readDirectory(dir)).toEqual(["tests.json"])
        expect(yield* fs.readFileString(dir + "/tests.json")).toBe("original")
      }
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ))
