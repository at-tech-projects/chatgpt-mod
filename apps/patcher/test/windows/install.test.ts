import { expect, test } from "bun:test"

import { Effect, FileSystem, Option } from "effect"

import { parseAsar, readEntry } from "../../src/archive/asar.ts"
import { doctor } from "../../src/distributions/windows/copy/doctor.ts"
import { install } from "../../src/distributions/windows/copy/install.ts"
import { launch } from "../../src/distributions/windows/copy/launch.ts"
import { assertOutsideOfficial, isOfficialPath } from "../../src/distributions/windows/guard.ts"
import { status, stop } from "../../src/distributions/windows/inspect.ts"
import { processesUnder } from "../../src/distributions/windows/processes.ts"
import { read, scenario } from "../support/world.ts"

const decoder = new TextDecoder()

test("Windows process matching normalizes both paths and respects the directory boundary", () => {
  const copy = { id: 1, path: "C:\\User\\ChatGPT-Mod\\app-1\\ChatGPT.exe" }
  const sibling = { id: 2, path: "C:/User/chatgpt-mod-old/app-1/ChatGPT.exe" }
  const store = { id: 3, path: "C:/Program Files/WindowsApps/OpenAI.Codex/app/ChatGPT.exe" }
  expect(processesUnder("c:/User/chatgpt-mod/", [copy, sibling, store])).toEqual([copy])
})

test("install patches a copy of the Store app and leaves the Store files untouched", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const store = `${world.root}/WindowsApps/OpenAI.Codex_1.0.0.0/app`
      const pristine = yield* read(`${store}/resources/app.asar`)
      const manifest = yield* install({ force: false })
      const copy = `${world.root}/local/chatgpt-mod/app-1.0.0.0`
      expect(manifest.appDir.replaceAll("\\", "/")).toBe(copy.replaceAll("\\", "/"))
      expect(manifest.plugins).toEqual(["demo"])

      expect(yield* read(`${store}/resources/app.asar`)).toEqual(pristine)
      expect(decoder.decode(yield* read(`${copy}/chrome.dll`))).toBe("engine")
      const archive = yield* parseAsar(yield* read(`${copy}/resources/app.asar`))
      const main = decoder.decode((yield* readEntry(archive, manifest.entry)).bytes)
      expect(main).toContain("chatgpt-mod bootstrap")
      expect(main).toContain("loader.cjs")
      expect(main.endsWith('start("1.0.0.0")')).toBe(true)
      expect(decoder.decode(yield* read(`${copy}/ChatGPT.exe`))).toContain(
        manifest.patchedHeaderHash,
      )
      expect(decoder.decode(yield* read(manifest.loaderFile))).toBe("loader()")
      const plugin = `${world.root}/roaming/chatgpt-mod/plugins/demo/renderer.js`
      expect(decoder.decode(yield* read(plugin))).toBe("demo()")
    }),
  )
})

test("legacy installs keep existing plugins and ignore non-plugin files", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dist = `${world.root}/dist/plugins`
      yield* fs.writeFileString(`${dist}/notes.txt`, "ignored")
      yield* fs.makeDirectory(`${dist}/empty`)
      yield* fs.makeDirectory(`${dist}/legacy`)
      const manifest = { id: "legacy", name: "Legacy", version: "0.0.1", protocol: 1 }
      yield* fs.writeFileString(`${dist}/legacy/plugin.json`, JSON.stringify(manifest))
      yield* fs.writeFileString(`${dist}/legacy/renderer.js`, "legacy()")
      expect((yield* install({ force: false })).plugins.toSorted()).toEqual(["demo", "legacy"])
      const plugins = `${world.root}/roaming/chatgpt-mod/plugins`
      expect((yield* fs.readDirectory(plugins)).toSorted()).toEqual(["demo", "legacy"])
      yield* fs.writeFileString(`${plugins}/demo/renderer.js`, "local()")
      yield* fs.writeFileString(`${plugins}/legacy/config.json`, "kept")
      yield* install({ force: true })
      expect(yield* fs.readFileString(`${plugins}/demo/renderer.js`)).toBe("local()")
      expect(yield* fs.readFileString(`${plugins}/legacy/config.json`)).toBe("kept")
    }),
  )
})

test("a partial registry never falls back to copying the plugins directory", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      for (const name of ["registry.sig", "registry.json"]) {
        const file = `${world.root}/dist/${name}`
        yield* fs.writeFileString(file, "incomplete")
        expect((yield* Effect.flip(install({ force: false })))._tag).toBe("RegistryError")
        expect(yield* fs.exists(`${world.root}/roaming`)).toBe(false)
        yield* fs.remove(file)
      }
    }),
  )
})

test("launch installs on first run and repatches after a Store update", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      yield* launch({ debugPort: Option.some(9333), dev: false, doctor: false })
      world.storeVersion.current = "1.1.0.0"
      yield* launch({ debugPort: Option.none(), dev: true, examples: true, doctor: false })
      const [first, second] = world.started
      expect(first?.exe.replaceAll("\\", "/")).toEndWith("chatgpt-mod/app-1.0.0.0/ChatGPT.exe")
      expect(first?.args[1]).toBe("--remote-debugging-port=9333")
      expect(first?.args[0]).toStartWith("--user-data-dir=")
      expect(second?.exe.replaceAll("\\", "/")).toEndWith("chatgpt-mod/app-1.1.0.0/ChatGPT.exe")
      expect(first?.env).not.toHaveProperty("CODEX_HOME")
      expect(first?.env).not.toHaveProperty("USERPROFILE")
      const base = world.root.replaceAll("\\", "/")
      const home = base + "/local/chatgpt-mod/dev"
      const env = Object.fromEntries(
        Object.entries(second?.env ?? {}).map(([key, value]) => [
          key,
          String(value).replaceAll("\\", "/"),
        ]),
      )
      expect(env).toMatchObject({
        HOME: home,
        USERPROFILE: home,
        CHATGPT_MOD_EXAMPLES: "1",
        CODEX_HOME: home + "/.codex",
        CODEX_SQLITE_HOME: home + "/.codex",
        CODEX_ELECTRON_USER_DATA_PATH: home + "/profile",
        CHATGPT_MOD_CONFIG: home + "/config.json",
        CHATGPT_MOD_LOADER: base + "/dist/loader/loader.cjs",
        CHATGPT_MOD_PLUGINS: base + "/dist/plugins",
      })
      expect(second?.args[0]?.replaceAll("\\", "/")).toBe("--user-data-dir=" + home + "/profile")
      const current = yield* status
      expect(current.upToDate).toBe(true)
      expect(current.installed?.storeVersion).toBe("1.1.0.0")
    }),
  )
})

test("install refuses while the copy runs and stop only targets the copy", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      world.processes.push(
        { id: 1, path: "C:\\Program Files\\WindowsApps\\OpenAI.Codex\\app\\ChatGPT.exe" },
        { id: 2, path: `${world.root}\\local\\chatgpt-mod\\app-1.0.0.0\\ChatGPT.exe` },
      )
      const refused = yield* Effect.flip(install({ force: false }))
      expect(refused._tag).toBe("AppRunningError")
      expect(yield* stop).toEqual([2])
      expect(world.stopped).toEqual([2])
    }),
  )
})

test("install explains that the build is missing", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      yield* fs.remove(`${world.root}/dist/loader/loader.cjs`)
      const error = yield* Effect.flip(install({ force: false }))
      expect(error._tag).toBe("BuildMissingError")
    }),
  )
})

test("a new build is checked before launch: reports are written and the checked copy stopped", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      yield* launch({ debugPort: Option.none(), dev: false, doctor: true })
      const [checked, started] = world.started
      expect(checked?.args).toContain("--remote-debugging-port=9339")
      expect(world.probes).toEqual(["ready:9339", "conformance:9339"])
      expect(world.stopped).toEqual([4242])
      expect(started?.args).not.toContain("--remote-debugging-port=9339")
      const reports = `${world.root}/local/chatgpt-mod/reports/1.0.0.0`
      const summary = yield* fs.readFileString(`${reports}/summary.md`)
      expect(summary).toContain("conformance ok")
      expect(yield* fs.exists(`${reports}/conformance.json`)).toBe(true)

      world.probes.length = 0
      yield* launch({ debugPort: Option.none(), dev: false, doctor: true })
      expect(world.probes).toEqual([])
    }),
  )
})

test("doctor reports a broken build, writes the fidelity report and never stops an attached copy", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      yield* install({ force: false })
      world.broken.value = true
      const report = yield* doctor({ port: 9400, attach: true, dev: false, fidelity: true })
      expect(report.ok).toBe(false)
      expect(report.summary[0]).toContain("-> update profile")
      expect(world.started).toEqual([])
      expect(world.stopped).toEqual([])
      expect(world.probes).toEqual(["ready:9400", "conformance:9400", "fidelity:9400"])
      expect(yield* fs.exists(`${report.reports}/fidelity.json`)).toBe(true)
    }),
  )
})

test("Windows dev launch and its automatic doctor never repair the user's Codex file", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const dir = world.root + "/codex"
      const file = dir + "/config.toml"
      const original =
        'notify = ["' + world.root.replaceAll("\\", "/") + '/local/chatgpt-mod/app-1.0.0.0/helper"]'
      yield* fs.makeDirectory(dir)
      yield* fs.writeFileString(file, original)
      yield* launch({ debugPort: Option.none(), dev: true, doctor: true })
      expect(yield* fs.readFileString(file)).toBe(original)
      expect(yield* fs.exists(file + ".chatgpt-mod.bak")).toBe(false)
      expect(world.started).toHaveLength(2)
      for (const { env } of world.started) expect(env).toHaveProperty("CODEX_HOME")
    }),
  )
})

test("write destinations are refused when they resolve into the official install", async () => {
  expect(isOfficialPath("C:/Program Files/WindowsApps/X/app")).toBe(true)
  expect(isOfficialPath("c:\\store\\app\\x", "C:/Store/app")).toBe(true)
  expect(isOfficialPath("c:/store/app-copy", "C:/Store/app")).toBe(false)
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const store = `${world.root}/WindowsApps/OpenAI.Codex_1.0.0.0`
      const link = `${world.root}/link`
      yield* fs.symlink(store, link)
      const direct = yield* Effect.flip(assertOutsideOfficial([`${store}/app/new`], store))
      const linked = yield* Effect.flip(assertOutsideOfficial([`${link}/new/deeper`], store))
      expect(direct._tag).toBe("ProcessError")
      expect(linked._tag).toBe("ProcessError")
      yield* assertOutsideOfficial([`${world.root}/local/chatgpt-mod/app`], store)
    }),
  )
})
