import { expect, test } from "bun:test"

import { Effect, FileSystem, Option } from "effect"

import { parseAsar, readEntry } from "../src/asar.ts"
import { status, stop } from "../src/inspect.ts"
import { install } from "../src/install.ts"
import { launch } from "../src/launch.ts"
import { read, scenario } from "./world.ts"

const decoder = new TextDecoder()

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

test("launch installs on first run and repatches after a Store update", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      yield* launch({ debugPort: Option.some(9333), dev: false })
      world.storeVersion.current = "1.1.0.0"
      yield* launch({ debugPort: Option.none(), dev: true })
      const [first, second] = world.started
      expect(first?.exe.replaceAll("\\", "/")).toEndWith("chatgpt-mod/app-1.0.0.0/ChatGPT.exe")
      expect(first?.args[1]).toBe("--remote-debugging-port=9333")
      expect(first?.args[0]).toStartWith("--user-data-dir=")
      expect(second?.exe.replaceAll("\\", "/")).toEndWith("chatgpt-mod/app-1.1.0.0/ChatGPT.exe")
      expect(Object.keys(second?.env ?? {})).toEqual(["CHATGPT_MOD_LOADER", "CHATGPT_MOD_PLUGINS"])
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
