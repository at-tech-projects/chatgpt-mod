import { expect, test } from "bun:test"

import { Effect, FileSystem, Path } from "effect"

import { install } from "../../src/distributions/windows/copy/install.ts"
import { prune, reasonToKeep } from "../../src/distributions/windows/prune.ts"
import { scenario } from "../support/world.ts"

/** A fake %LOCALAPPDATA% / %APPDATA% with every kind of leftover next to the current install. */
const leftovers = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const local = path.join(root, "local")
    const file = (...parts: Array<string>) =>
      Effect.gen(function* () {
        const target = path.join(...parts)
        yield* fs.makeDirectory(path.dirname(target), { recursive: true })
        yield* fs.writeFileString(target, "x".repeat(1000))
        return target
      })
    yield* file(local, "chatgpt-mod", "app-0.9.0.0", "ChatGPT.exe")
    yield* file(local, "chatgpt-mod", "app-1.1.0.0.partial", "ChatGPT.exe")
    const helper = yield* file(local, "chatgpt-mod-busy", "app-1.0.0.0", "node_repl.exe")
    yield* file(local, "chatgpt-mod-named", "profile", "Local State")
    yield* file(local, "chatgpt-mod-free", "app-1.0.0.0", "ChatGPT.exe")
    yield* file(root, "roaming", "chatgpt-mod-free", "config.json")
    yield* file(local, "other-app", "keep.txt")
    const config = yield* file(root, "codex", "config.toml")
    yield* fs.writeFileString(
      config,
      `log_dir = '${path.join(local, "chatgpt-mod-named", "profile")}'`,
    )
    return { local, helper }
  })

const names = (candidates: ReadonlyArray<{ readonly path: string }>) =>
  candidates.map((candidate) => candidate.path.split(/[\\/]/u).slice(-2).join("/")).toSorted()

test("prune lists what nothing uses and why the rest stays, without deleting anything", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      yield* install({ force: false })
      const { helper } = yield* leftovers(world.root)
      world.processes.push({ id: 7, path: helper })
      const report = yield* prune({ apply: false })
      const removable = report.candidates.filter((candidate) => candidate.keptBecause === null)
      expect(names(removable)).toEqual([
        "chatgpt-mod/app-0.9.0.0",
        "chatgpt-mod/app-1.1.0.0.partial",
        "local/chatgpt-mod-free",
        "roaming/chatgpt-mod-free",
      ])
      const kept = Object.fromEntries(
        report.candidates.flatMap((candidate): Array<[string, string]> =>
          candidate.keptBecause === null
            ? []
            : [[names([candidate]).join(), candidate.keptBecause]],
        ),
      )
      expect(kept).toEqual({
        "local/chatgpt-mod-busy": "in use by node_repl.exe (7)",
        "local/chatgpt-mod-named": "named in ~/.codex/config.toml",
      })
      expect(report).toMatchObject({ applied: false, wouldFree: "0 MB" })
      for (const candidate of report.candidates) expect(yield* fs.exists(candidate.path)).toBe(true)
    }),
  )
})

test("prune --yes removes only the free folders and never the current install", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const manifest = yield* install({ force: false })
      const { local, helper } = yield* leftovers(world.root)
      world.processes.push({ id: 7, path: helper })
      const report = yield* prune({ apply: true })
      const gone = report.candidates.filter((candidate) => candidate.removed === true)
      expect(gone).toHaveLength(4)
      for (const candidate of gone) expect(yield* fs.exists(candidate.path)).toBe(false)
      expect(yield* fs.exists(manifest.appDir)).toBe(true)
      expect(yield* fs.exists(manifest.loaderFile)).toBe(true)
      expect(yield* fs.exists(helper)).toBe(true)
      expect(yield* fs.exists(`${local}/other-app/keep.txt`)).toBe(true)
      expect(yield* fs.exists(`${local}/chatgpt-mod-named`)).toBe(true)
    }),
  )
})

test("a folder that holds the current install or lives under WindowsApps is always kept", () => {
  const context = {
    protectedDirs: [String.raw`C:\Users\me\AppData\Local\chatgpt-mod\app-2.0`],
    processes: [],
    codexConfig: null,
  }
  expect(reasonToKeep(String.raw`C:\Users\me\AppData\Local\chatgpt-mod`, context)).toContain(
    "holds",
  )
  expect(reasonToKeep(String.raw`C:\Program Files\WindowsApps\OpenAI.Codex_1\app`, context)).toBe(
    "under WindowsApps",
  )
  expect(
    reasonToKeep(String.raw`C:\Users\me\AppData\Local\chatgpt-mod\app-1.0`, context),
  ).toBeNull()
})
