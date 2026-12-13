import { expect, test } from "bun:test"

import { Effect, FileSystem, Option, Path } from "effect"

import { install } from "../../src/distributions/windows/copy/install.ts"
import { launch } from "../../src/distributions/windows/copy/launch.ts"
import { stop } from "../../src/distributions/windows/inspect.ts"
import { repairCodexConfig } from "../../src/distributions/windows/shared-config.ts"
import { scenario } from "../support/world.ts"

/** What Codex desktop writes at startup: notify helper and node_repl server of its own folder. */
const config = (app: string, pipe: string) =>
  [
    String.raw`notify = [ "${app.replaceAll("\\", "\\\\")}\\resources\\codex-computer-use.exe", "turn-ended" ]`,
    "",
    "[mcp_servers.node_repl.env]",
    String.raw`NODE_REPL_NODE_PATH = '${app}\resources\cua_node\bin\node.exe'`,
    "SKY_CUA_NATIVE_PIPE_DIRECTORY = '\\\\.\\pipe\\" + pipe + "'",
    "",
  ].join("\n")

const setup = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const manifest = yield* install({ force: false })
  const file = path.join(
    path.dirname(manifest.loaderFile),
    "..",
    "..",
    "..",
    "codex",
    "config.toml",
  )
  yield* fs.makeDirectory(path.dirname(file), { recursive: true })
  return { fs, file, copy: manifest.appDir, official: path.join(manifest.storeLocation, "app") }
})

test("stop gives ~/.codex/config.toml back to the official app, pipe included", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const { fs, file, copy, official } = yield* setup
      yield* fs.writeFileString(file, config(copy, "codex-computer-use-copy"))
      world.processes.push(
        { id: 1, path: String.raw`C:\Program Files\WindowsApps\OpenAI.Codex\app\ChatGPT.exe` },
        { id: 2, path: `${copy}\\ChatGPT.exe` },
      )
      world.pipes.push("codex-computer-use-official", "other-pipe")
      expect(yield* stop).toEqual([2])
      expect(yield* fs.readFileString(file)).toBe(config(official, "codex-computer-use-official"))
      expect(yield* fs.readFileString(`${file}.chatgpt-mod.bak`)).toBe(
        config(copy, "codex-computer-use-copy"),
      )
    }),
  )
})

test("the pipe is kept when it cannot be told apart, and an official config is untouched", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const { fs, file, copy, official } = yield* setup
      yield* fs.writeFileString(file, config(copy, "codex-computer-use-copy"))
      world.pipes.push("codex-computer-use-a", "codex-computer-use-b")
      const report = yield* repairCodexConfig
      expect(report.pipeRestored).toBe(false)
      expect(yield* fs.readFileString(file)).toBe(config(official, "codex-computer-use-copy"))
      const again = yield* repairCodexConfig
      expect(again).toEqual({ file, replaced: [], pipeRestored: false, backup: null })
    }),
  )
})

test("the launched copy is told where the official app lives", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const path = yield* Path.Path
      yield* launch({ debugPort: Option.none(), dev: false, doctor: false })
      const official = path.join(world.root, "WindowsApps", "OpenAI.Codex_1.0.0.0", "app")
      expect(world.started[0]?.env).toEqual({
        CHATGPT_MOD_OFFICIAL_APP: official,
        CHATGPT_MOD_EXAMPLES: "0",
      })
    }),
  )
})
