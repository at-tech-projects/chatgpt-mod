import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, rm, rmdir, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { Effect } from "effect"

import { type AppPage, injectInto } from "../src/main/inject.ts"

const roots: Array<string> = []
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      const plugins = join(root, "plugins")
      await Promise.all(
        (await readdir(plugins)).map(async (dir) => {
          const path = join(plugins, dir)
          await rm(join(path, "plugin.json"), { force: true })
          await rm(join(path, "renderer.js"), { force: true })
          await rmdir(path)
        }),
      )
      await rmdir(plugins)
      await rm(join(root, "config.json"), { force: true })
      await unlink(join(root, "renderer-host.js"))
      await rmdir(root)
    }),
  )
})

const fixture = async (config: unknown) => {
  const root = await mkdtemp(join(tmpdir(), "chatgpt-mod-loader-"))
  roots.push(root)
  const plugin = async (dir: string, id: string, protocol = 1) => {
    await mkdir(join(root, "plugins", dir), { recursive: true })
    await writeFile(
      join(root, "plugins", dir, "plugin.json"),
      JSON.stringify({ id, name: id, version: "1.0.0", protocol }),
    )
    await writeFile(join(root, "plugins", dir, "renderer.js"), `run(${JSON.stringify(id)})`)
  }
  await writeFile(join(root, "renderer-host.js"), "host()")
  await writeFile(join(root, "config.json"), JSON.stringify(config))
  await plugin("b-second", "second")
  await plugin("a-first", "first")
  await plugin("c-disabled", "disabled")
  await plugin("d-future", "future", 99)
  await mkdir(join(root, "plugins", "e-broken"))
  return {
    appVersion: "26.1201.41126",
    hostFile: join(root, "renderer-host.js"),
    pluginsDir: join(root, "plugins"),
    configFile: join(root, "config.json"),
  }
}

const recordingPage = () => {
  const scripts: Array<string> = []
  const page: AppPage = {
    url: "app://-/index.html",
    run: (script) => Effect.sync(() => scripts.push(script)),
  }
  return { page, scripts }
}

test("injects the host, the boot payload (configs and saved settings), then enabled plugins in directory order", async () => {
  const settings = await fixture({
    plugins: {
      disabled: { enabled: false },
      first: { config: { level: 2 }, settings: { theme: "dark" } },
    },
  })
  const { page, scripts } = recordingPage()
  await Effect.runPromise(injectInto(page, settings))
  expect(scripts).toEqual([
    "host()",
    'globalThis["__chatgptMod"].configure({"protocol":1,"appVersion":"26.1201.41126","configs":{"first":{"level":2}},"settings":{"first":{"theme":"\\"dark\\""}}})',
    'run("first")',
    'run("second")',
  ])
})

test("a missing configuration file enables every compatible plugin", async () => {
  const settings = await fixture({})
  await rm(settings.configFile)
  const { page, scripts } = recordingPage()
  await Effect.runPromise(injectInto(page, settings))
  expect(scripts.slice(2)).toEqual(['run("first")', 'run("second")', 'run("disabled")'])
})

test("duplicate ids run neither bundle and leave unrelated plugins active", async () => {
  const settings = await fixture({ plugins: { disabled: { enabled: false } } })
  const dir = join(settings.pluginsDir, "other")
  await mkdir(dir)
  await writeFile(
    join(dir, "plugin.json"),
    JSON.stringify({ id: "first", name: "Other", version: "2.0.0", protocol: 1 }),
  )
  await writeFile(join(dir, "renderer.js"), "other()")
  const { page, scripts } = recordingPage()
  await Effect.runPromise(injectInto(page, settings))
  expect(scripts.slice(2)).toEqual(['run("second")'])
})

test("example selection uses manifest ids and never overrides a disabled plugin", async () => {
  const settings = await fixture({
    plugins: { disabled: { enabled: false }, first: { enabled: true } },
  })
  const normal = recordingPage()
  const optedIn = recordingPage()
  await Effect.runPromise(
    injectInto(normal.page, { ...settings, excludedPlugins: ["first", "disabled"] }),
  )
  await Effect.runPromise(injectInto(optedIn.page, { ...settings, excludedPlugins: [] }))
  expect(normal.scripts.slice(2)).toEqual(['run("second")'])
  expect(optedIn.scripts.slice(2)).toEqual(['run("first")', 'run("second")'])
})
