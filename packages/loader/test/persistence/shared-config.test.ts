import { expect, test } from "bun:test"
import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { Effect, Logger } from "effect"

import { guardSharedConfig } from "../../src/main/persistence/shared-config.ts"

const OFFICIAL = String.raw`C:\Program Files\WindowsApps\OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0\app`
const COPY = String.raw`C:\Users\me\AppData\Local\chatgpt-mod\app-26.1201.5006.0`

const written = (app: string, pipe: string) =>
  [
    "[mcp_servers.node_repl]",
    String.raw`command = '${app}\resources\cua_node\bin\node_repl.exe'`,
    "",
    "[mcp_servers.node_repl.env]",
    String.raw`SKY_CUA_NATIVE_PIPE_DIRECTORY = '\\.\pipe\codex-computer-use-${pipe}'`,
    "",
  ].join("\n")

const read = (file: string) => Effect.promise(() => readFile(file, "utf8"))

const write = (file: string, text: string) => Effect.promise(() => writeFile(file, text))

/** Waits up to 5 s for the guard to bring the file to the expected text. */
const until = (file: string, expected: string) =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if ((yield* read(file)) === expected) return
      yield* Effect.sleep("50 millis")
    }
    expect(yield* read(file)).toBe(expected)
  })

test("the copy's own startup writes are handed back to the official app at once", async () => {
  const home = await mkdtemp(join(tmpdir(), "chatgpt-mod-codex-home-"))
  const file = join(home, "config.toml")
  await writeFile(file, written(OFFICIAL, "official-1"))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* guardSharedConfig({
          codexHome: home,
          copyAppDir: COPY,
          officialAppDir: Effect.succeedNone,
          every: "200 millis",
        })
        // The copy starts and writes its paths and pipe, as Codex desktop does at startup.
        yield* write(file, written(COPY, "copy"))
        yield* until(file, written(OFFICIAL, "official-1"))
        // The official app restarts with a new pipe, then the copy writes again.
        yield* write(file, written(OFFICIAL, "official-2"))
        yield* Effect.sleep("400 millis")
        yield* write(file, written(COPY, "copy"))
        yield* until(file, written(OFFICIAL, "official-2"))
      }),
    ),
  )
})

test("the official folder given by the patcher wins when the config never named it", async () => {
  const home = await mkdtemp(join(tmpdir(), "chatgpt-mod-codex-home-"))
  const file = join(home, "config.toml")
  await writeFile(file, written(COPY, "copy"))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* guardSharedConfig({
          codexHome: home,
          copyAppDir: COPY,
          officialAppDir: Effect.succeedSome(OFFICIAL),
          every: "200 millis",
        })
        yield* until(file, written(OFFICIAL, "copy"))
      }),
    ),
  )
})

test("a private Codex home is neither watched nor rewritten", async () => {
  const home = await mkdtemp(join(tmpdir(), "chatgpt-mod-codex-home-"))
  const file = join(home, "config.toml")
  await writeFile(file, written(COPY, "copy"))
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* guardSharedConfig({
          codexHome: home,
          copyAppDir: COPY,
          officialAppDir: Effect.succeedSome(OFFICIAL),
          every: "20 millis",
          privateHome: true,
        })
        yield* write(file, written(COPY, "copy-2"))
        yield* Effect.sleep("300 millis")
        expect(yield* read(file)).toBe(written(COPY, "copy-2"))
      }),
    ),
  )
})

test("an unknown official app is reported once, not at every safety-net check", async () => {
  const home = await mkdtemp(join(tmpdir(), "chatgpt-mod-codex-home-"))
  const file = join(home, "config.toml")
  await writeFile(file, written(COPY, "copy"))
  const warnings: unknown[] = []
  const capture = Logger.make(({ logLevel, message }) => {
    if (logLevel === "Warn") warnings.push(message)
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* guardSharedConfig({
          codexHome: home,
          copyAppDir: COPY,
          officialAppDir: Effect.succeedNone,
          every: "20 millis",
        })
        yield* Effect.sleep("400 millis")
      }),
    ).pipe(Effect.provide(Logger.layer([capture]))),
  )
  expect(warnings).toHaveLength(1)
  expect(await readFile(file, "utf8")).toBe(written(COPY, "copy"))
})
