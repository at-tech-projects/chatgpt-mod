import { Config, Effect, FileSystem, Schedule } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { Layout } from "./layout.ts"
import { automationMarker as marker } from "./mac-automation.ts"
import { macInventory, removeInventory } from "./mac-files.ts"
import { bundleName, MacCopyError, macId } from "./mac-layout.ts"
import { macCommand, requireStopped } from "./mac-processes.ts"
import { checkDirectory, fileType } from "./registry/files.ts"

const appFolder = /^app-[a-f0-9]{64}$/u
type Candidate = { path: string; kind: "bundle" | "automation" }

const verifyCandidate = ({ path, kind }: Candidate, root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* checkDirectory(path)
    const names = yield* fs.readDirectory(path)
    if (kind === "automation") {
      if (
        names.some((n) => !["home", "tmp", marker.slice(1)].includes(n)) ||
        (yield* fileType(path + marker)) !== "File" ||
        (yield* fs.readFileString(path + marker)) !== root
      )
        return yield* new MacCopyError({ message: "Unrecognized automation profile" })
      return
    }
    const bundle = path + "/" + bundleName
    if (names.length !== 1 || names[0] !== bundleName)
      return yield* new MacCopyError({ message: "Unexpected files next to the bundle" })
    yield* checkDirectory(bundle + "/Contents/MacOS")
    yield* macCommand("/usr/bin/codesign", [
      "--verify",
      "--deep",
      "--strict",
      '-R=identifier "' + macId + '"',
      bundle,
    ])
  })

const idle = (path: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    // lsof returns 1 for an empty selection. A helper may outlive the main process
    // and still be writing Git files even when its executable lives outside this tree.
    const code = yield* spawner.exitCode(
      ChildProcess.make("/usr/sbin/lsof", ["-nP", "-Fp", "+D", path]),
    )
    if (Number(code) !== 1)
      return yield* new MacCopyError({ message: "Cannot confirm that the folder is idle" })
  })

const inspect = (item: Candidate, root: string, apply: boolean) =>
  Effect.gen(function* () {
    yield* verifyCandidate(item, root)
    yield* idle(item.path)
    const inventory = yield* macInventory(item.path)
    if (apply) {
      yield* idle(item.path)
      yield* removeInventory(inventory)
    }
    return { ...item, bytes: inventory.bytes, removed: apply }
  }).pipe(
    Effect.retry({
      times: apply && item.kind === "automation" ? 6 : 0,
      schedule: Schedule.spaced("1 second"),
    }),
    Effect.catch((error) =>
      Effect.succeed({ ...item, keptBecause: error.message, removed: false, bytes: 0 }),
    ),
  )

export const olderBundles = (root: string, names: readonly string[], keep: string) =>
  names
    .filter((name) => appFolder.test(name) && root + "/" + name + "/" + bundleName !== keep)
    .map((name): Candidate => ({ path: root + "/" + name, kind: "bundle" }))

export const pruneMacBundles = (keep: string, apply: boolean) =>
  Effect.gen(function* () {
    const { root } = yield* Layout
    const fs = yield* FileSystem.FileSystem
    const names = yield* fs.readDirectory(root)
    if (!names.some((n) => appFolder.test(n) && root + "/" + n + "/" + bundleName === keep))
      return yield* new MacCopyError({ message: "Missing verified bundle to retain" })
    yield* checkDirectory(keep)
    return yield* Effect.forEach(olderBundles(root, names, keep), (item) =>
      inspect(item, root, apply),
    )
  })

export const pruneMacAutomation = (apply: boolean) =>
  Effect.gen(function* () {
    yield* requireStopped
    const { root } = yield* Layout
    const fs = yield* FileSystem.FileSystem
    const temp = yield* fs.realPath(yield* Config.String("TMPDIR").pipe(Config.withDefault("/tmp")))
    const candidates: Candidate[] = []
    for (const base of [root, temp]) {
      const pattern =
        base === root ? /^automation-[a-zA-Z0-9_-]+$/u : /^chatgpt-mod-automation-[a-zA-Z0-9_-]+$/u
      for (const name of yield* fs.readDirectory(base)) {
        if (!pattern.test(name)) continue
        const path = base + "/" + name
        if ((yield* fileType(path)) === "Directory" && (yield* fileType(path + marker)) === "File")
          candidates.push({ kind: "automation", path })
      }
    }
    if (apply && candidates.length > 0) yield* Effect.sleep("1 second")
    return yield* Effect.forEach(candidates, (item) => inspect(item, root, apply))
  })
