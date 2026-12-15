import { expect, test } from "bun:test"
import { dirname, join } from "node:path"

import { LOADER_LOG_ENV } from "@chatgpt-mod/protocol"
import { ConfigProvider, Effect } from "effect"

import { resolveLogFile } from "../src/main/settings.ts"

const loaderFile = "/repo/dist/loader/loader.cjs"
const logFile = (env: Record<string, string>) =>
  Effect.runSync(
    resolveLogFile(loaderFile).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env)),
    ),
  )

test("each launch writes to the log file the patcher names for it", () => {
  const first = logFile({ [LOADER_LOG_ENV]: "/runs/a/loader.log" })
  const second = logFile({ [LOADER_LOG_ENV]: "/mod/loader-b.log" })
  expect(first).toBe("/runs/a/loader.log")
  expect(second).toBe("/mod/loader-b.log")
  expect(first).not.toBe(second)
})

test("without a usable path the log stays next to the loader", () => {
  // Joined like the loader does, with the separator of the system.
  const shared = join(dirname(loaderFile), "loader.log")
  expect(logFile({})).toBe(shared)
  expect(logFile({ [LOADER_LOG_ENV]: "" })).toBe(shared)
  expect(logFile({ [LOADER_LOG_ENV]: "relative/loader.log" })).toBe(shared)
})
