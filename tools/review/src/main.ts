import { BunRuntime } from "@effect/platform-bun"
import { Config, Console, Effect } from "effect"

import { captures, sources } from "./server/report.ts"
import { start } from "./server/start.ts"

const dir = Bun.fileURLToPath(new URL("../.output", import.meta.url))
const report = dir + "/tests.json"

const capture = async () => {
  const pending = dir + "/pending-" + crypto.randomUUID() + ".json"
  const child = Bun.spawn(
    [
      "bun",
      "x",
      "--bun",
      "playwright",
      "test",
      "--project=components",
      "--workers=4",
      "--reporter=list,json",
      "--output=" + dir + "/results",
    ],
    {
      env: { ...Bun.env, PLAYWRIGHT_JSON_OUTPUT_NAME: pending },
      stdout: "inherit",
      stderr: "inherit",
    },
  )
  if ((await child.exited) !== 0)
    throw new Error("Component tests failed. Previous review preserved.")
  const file = Bun.file(pending)
  const rows = captures(await file.json(), sources(), new Date().toISOString())
  await Bun.write(report, file)
  await file.unlink()
  return rows
}
const load = async () => {
  const file = Bun.file(report)
  if (Bun.argv.includes("--refresh") || !(await file.exists())) return capture()
  return captures(await file.json(), sources(), new Date(file.lastModified).toISOString())
}
const program = Effect.gen(function* () {
  const port = yield* Config.Port("REVIEW_PORT").pipe(Config.withDefault(4176))
  const app = yield* Effect.acquireRelease(
    Effect.tryPromise(async () => start(port, dir, await load())),
    (s) => Effect.promise(s.stop),
  )
  yield* Console.log("Revue · " + String(app.count) + " captures · " + app.origin)
  return yield* Effect.never
})
BunRuntime.runMain(Effect.scoped(program))
