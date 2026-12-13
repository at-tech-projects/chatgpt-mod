import { afterEach, expect, test } from "bun:test"
import { mkdtemp, readFile, realpath, rename, rm, rmdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { Effect, Exit } from "effect"

import { withSetting, writeSetting } from "../../src/main/persistence/config-store.ts"
import { readBridge, windowPanelOf } from "../../src/renderer/bridge.ts"

const roots: Array<string> = []
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await Promise.all(
        ["config.json", "config.json.worktrees.partial"].map((name) =>
          rm(join(root, name), { force: true }),
        ),
      )
      await rmdir(root)
    }),
  )
})

const tempFile = async (content?: string) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chatgpt-mod-config-")))
  roots.push(root)
  const file = join(root, "config.json")
  if (content !== undefined) await writeFile(file, content)
  return file
}

test("a setting write keeps everything else the user wrote, and null removes the value", () => {
  const config = {
    theme: "x",
    plugins: { a: { enabled: false, config: { n: 1 }, settings: { q: "old", k: 1 } } },
  }
  const written = withSetting(config, { plugin: "a", key: "q", json: '"new"' })
  expect(written).toEqual({
    theme: "x",
    plugins: { a: { enabled: false, config: { n: 1 }, settings: { q: "new", k: 1 } } },
  })
  expect(withSetting(written, { plugin: "a", key: "k", json: null })).toEqual({
    theme: "x",
    plugins: { a: { enabled: false, config: { n: 1 }, settings: { q: "new" } } },
  })
  expect(withSetting({}, { plugin: "b", key: "x", json: "true" })).toEqual({
    plugins: { b: { settings: { x: true } } },
  })
})

test("config.json is created when missing and never overwritten when it is not valid JSON", async () => {
  const missing = await tempFile()
  await Effect.runPromise(writeSetting(missing, { plugin: "p", key: "k", json: "[1,2]" }))
  expect(JSON.parse(await readFile(missing, "utf8"))).toEqual({
    plugins: { p: { settings: { k: [1, 2] } } },
  })

  const broken = await tempFile("{ oops")
  const exit = await Effect.runPromiseExit(
    writeSetting(broken, { plugin: "p", key: "k", json: "1" }),
  )
  expect(Exit.isFailure(exit)).toBe(true)
  expect(await readFile(broken, "utf8")).toBe("{ oops")
})

test("a setting overlapping a reserved CLI revocation cannot restore the authorization", async () => {
  const previous = JSON.stringify({
    worktreeProjects: { project: "/repository" },
    additional: true,
  })
  const revoked = JSON.stringify({ worktreeProjects: {}, additional: true })
  const file = await tempFile(previous)
  const stage = file + ".worktrees.partial"
  const write = writeSetting(file, { plugin: "demo", key: "enabled", json: "true" })

  // Hold the CLI writer at the point between its exclusive stage write and its rename.
  await writeFile(stage, revoked, { flag: "wx" })
  expect(await Effect.runPromise(Effect.flip(write))).toBe("ConfigConflict")
  expect(await readFile(file, "utf8")).toBe(previous)
  expect(await readFile(stage, "utf8")).toBe(revoked)
  await rename(stage, file)

  await Effect.runPromise(write)
  expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
    worktreeProjects: {},
    additional: true,
    plugins: { demo: { settings: { enabled: true } } },
  })
})

test("the renderer reads the preload bridge only when it has the expected shape", async () => {
  expect(readBridge({})).toBeUndefined()
  expect(readBridge({ __chatgptModBridge: { invoke: 1 } })).toBeUndefined()
  const calls: Array<string> = []
  const bridge = readBridge({
    __chatgptModBridge: {
      invoke: (channel: string) => {
        calls.push(channel)
        return Promise.resolve("done")
      },
      on: () => () => calls.push("off"),
      intercept: () => () => calls.push("detached"),
    },
  })
  expect(await bridge?.invoke(bridge.channels.settingsWrite, {})).toBe("done")
  bridge?.on("chatgpt-mod:settings-changed", () => {
    calls.push("event")
  })()
  bridge?.intercept("x", (payload) => payload)()
  expect(calls).toEqual(["chatgpt-mod:settings-write", "off", "detached"])
  expect(windowPanelOf("?initialRoute=%2Fdetached-window&chatgptModPanel=demo%2Fpreview")).toBe(
    "demo/preview",
  )
  expect(windowPanelOf("")).toBeNull()
})
