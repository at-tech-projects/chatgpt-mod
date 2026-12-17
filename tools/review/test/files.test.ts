import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Schema } from "effect"

import { filesApi } from "../src/server/files.ts"
import { storage } from "../src/server/storage.ts"

const read = Schema.decodeUnknownSync(Schema.Struct({ stamp: Schema.String, files: Schema.String }))

test("ZIP cleanup requires a fresh preview after catalogue or file replacement", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dir = yield* fs.makeTempDirectoryScoped({
        directory: import.meta.dir,
        prefix: "atelier-",
      })
      const store = storage(":memory:")
      yield* Effect.addFinalizer(() => Effect.sync(store.close))
      const path = dir + "/exports/revue-" + crypto.randomUUID() + ".zip"
      yield* fs.makeDirectory(dir + "/exports")
      yield* fs.writeFileString(path, "original")
      yield* Effect.promise(async () => {
        let api = filesApi(store, store.catalog([]), dir)

        const preview = async () =>
          read(await (await api(new Request("http://localhost/usage"))).json())
        const clean = async (data: ReturnType<typeof read>) =>
          (
            await api(
              new Request("http://localhost/clean", {
                method: "POST",
                body: JSON.stringify({ kind: "exports", stamp: data.stamp, files: data.files }),
              }),
            )
          ).status
        const first = await preview()
        api = filesApi(store, store.catalog([]), dir)
        expect(await clean(first)).toBe(409)
        expect(await Bun.file(path).text()).toBe("original")
        const second = await preview()
        await Bun.file(path).unlink()
        await Bun.write(path, "replaced")
        expect(await clean(second)).toBe(409)
        expect(await Bun.file(path).text()).toBe("replaced")
        expect(await clean(await preview())).toBe(200)
        expect(await Bun.file(path).exists()).toBe(false)
      })
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ))
