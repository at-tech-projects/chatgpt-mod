import { Effect, FileSystem, Option, Schedule, Stream } from "effect"
import { ChildProcess } from "effect/process"

import { checkDirectory, fileType } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import {
  automationTemp,
  automationMarker as marker,
  automationLoaderLog,
  isRecent,
  legacyRunPattern,
  markedRecently,
  runPattern,
  usesProfile,
} from "./automation.ts"
import { macInventory, removeInventory } from "./files.ts"
import { bundleName, MacCopyError, macId } from "./layout.ts"
import { macCommand, requireStopped } from "./processes.ts"

const appFolder = /^app-[a-f0-9]{64}$/u
type Candidate = { path: string; kind: "bundle" | "automation" }

const verifyCandidate = ({ path, kind }: Candidate, root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* checkDirectory(path)
    const names = yield* fs.readDirectory(path)
    if (kind === "automation") {
      if (
        names.some((n) => !["home", "tmp", automationLoaderLog, marker.slice(1)].includes(n)) ||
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

const text = <E>(output: Stream.Stream<Uint8Array, E>) =>
  output.pipe(Stream.decodeText, Stream.mkString)

/**
 * Fails while a process holds a file under `path`. A helper may outlive the main process and
 * still be writing Git files even when its executable lives outside this tree. lsof 4.91 exits
 * with 1 for +D whether or not it lists a process, so its process records decide. Another exit
 * code, or a message on stderr such as a path it cannot stat, leaves the folder unconfirmed.
 */
export const idle = (path: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const lsof = yield* ChildProcess.make("/usr/sbin/lsof", ["-nP", "-Fp", "+D", path])
      const [records, warnings] = yield* Effect.all([text(lsof.stdout), text(lsof.stderr)], {
        concurrency: "unbounded",
      })
      const code = Number(yield* lsof.exitCode)
      if (/^p\d+$/mu.test(records))
        return yield* new MacCopyError({ message: "A process has a file open in the folder" })
      if ((code !== 0 && code !== 1) || warnings.trim() !== "")
        return yield* new MacCopyError({ message: "Cannot confirm that the folder is idle" })
    }),
  )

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

const automationCandidates = Effect.gen(function* () {
  const { root } = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const temp = yield* automationTemp
  const candidates: Candidate[] = []
  for (const base of [root, temp]) {
    const pattern = base === root ? legacyRunPattern : runPattern
    for (const name of yield* fs.readDirectory(base)) {
      if (!pattern.test(name)) continue
      const path = base + "/" + name
      if ((yield* fileType(path)) === "Directory" && (yield* fileType(path + marker)) === "File")
        candidates.push({ kind: "automation", path })
    }
  }
  return candidates
})

export const pruneMacAutomation = (apply: boolean) =>
  Effect.gen(function* () {
    yield* requireStopped
    const { root } = yield* Layout
    const candidates = yield* automationCandidates
    if (apply && candidates.length > 0) yield* Effect.sleep("1 second")
    return yield* Effect.forEach(candidates, (item) => inspect(item, root, apply))
  })

const kept = (item: Candidate, keptBecause: string) => ({
  ...item,
  keptBecause,
  removed: false,
  bytes: 0,
})

/**
 * Removes the disposable profiles that no running copy uses, for a disposable launch,
 * whether or not other copies run. A profile is in use when a copy's command line names its
 * `home/profile`. A recently marked profile may belong to a launch in progress and stays. An
 * unreadable command line keeps every profile.
 */
export const pruneIdleAutomation = (
  running: ReadonlyArray<{ readonly args: string | undefined }>,
  now: number,
) =>
  Effect.gen(function* () {
    const { root } = yield* Layout
    const unknown = running.some((copy) => copy.args === undefined)
    return yield* Effect.forEach(yield* automationCandidates, (item) =>
      Effect.gen(function* () {
        if (unknown) return kept(item, "a running copy has no readable command line")
        if (running.some((copy) => usesProfile(copy.args ?? "", item.path)))
          return kept(item, "used by a running copy")
        if (yield* markedRecently(item.path, now))
          return kept(item, "recent, may belong to a launch in progress")
        return yield* inspect(item, root, true)
      }).pipe(Effect.catch((error) => Effect.succeed(kept(item, error.message)))),
    )
  })

/** Removes one disposable profile once its copies have stopped. */
export const removeAutomationFolder = (path: string) =>
  Effect.gen(function* () {
    const { root } = yield* Layout
    return yield* inspect({ kind: "automation", path }, root, true)
  })

type Outcome = { removed: boolean; bytes: number; keptBecause?: string }

/**
 * Retired bundles are only removed by launch, once it has observed the new build
 * start (ADR 0033). The manual command lists them and never deletes them,
 * even with --yes.
 */
export const retiredBundleReport = <T extends Outcome>(items: readonly T[], yes: boolean) =>
  items.map((item) =>
    Object.assign(
      {},
      item,
      yes && item.keptBecause === undefined
        ? { keptBecause: "removed only after a verified start by launch" }
        : {},
    ),
  )

/** `bytes` counts every listed folder. The other two fields split it by outcome. */
export const pruneSummary = <T extends Outcome>(
  applied: boolean,
  keep: string,
  candidates: readonly T[],
) => ({
  applied,
  keep,
  candidates,
  bytes: candidates.reduce((sum, c) => sum + c.bytes, 0),
  removedBytes: candidates.reduce((sum, c) => sum + (c.removed ? c.bytes : 0), 0),
  keptBytes: candidates.reduce((sum, c) => sum + (c.removed ? 0 : c.bytes), 0),
})

/** Entry point of the manual prune command. It never deletes retired bundles. */
export const pruneMacReport = (keep: string, yes: boolean) =>
  Effect.gen(function* () {
    const retired = retiredBundleReport(yield* pruneMacBundles(keep, false), yes)
    const automation = yield* pruneMacAutomation(yes)
    const logs = yield* pruneLaunchLogs(yes, Date.now())
    return pruneSummary(yes, keep, [...retired, ...automation, ...logs])
  })

/** The two logs a launch leaves in the mod root, named after the launch id. */
const launchLog =
  /^(?:launch|loader)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.log$/u

/**
 * Old launch logs in the mod root: `launch-<id>.log` of every launch and `loader-<id>.log` of a
 * persistent one. prune runs with every copy stopped. The logs of the latest launch stay for
 * diagnosis, and a recent log may belong to a launch in progress. Links and folders stay.
 */
export const pruneLaunchLogs = (apply: boolean, now: number) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const { root } = yield* Layout
    const logs: Array<{ path: string; id: string; bytes: number; modified: Date | undefined }> = []
    for (const name of (yield* fs.readDirectory(root)).toSorted()) {
      const id = launchLog.exec(name)?.[1]
      const path = root + "/" + name
      if (id === undefined || (yield* fileType(path)) !== "File") continue
      const info = yield* fs.stat(path)
      logs.push({ path, id, bytes: Number(info.size), modified: Option.getOrUndefined(info.mtime) })
    }
    const latest = logs.toSorted(
      (a, b) => (b.modified?.getTime() ?? now) - (a.modified?.getTime() ?? now),
    )[0]?.id
    return yield* Effect.forEach(logs, ({ path, id, bytes, modified }) => {
      const item = { kind: "log" as const, path, bytes }
      if (id === latest)
        return Effect.succeed({ ...item, removed: false, keptBecause: "latest launch" })
      if (isRecent(modified, now))
        return Effect.succeed({
          ...item,
          removed: false,
          keptBecause: "recent, may belong to a launch in progress",
        })
      return (apply ? fs.remove(path) : Effect.void).pipe(
        Effect.as({ ...item, removed: apply }),
        Effect.catch((error) =>
          Effect.succeed({ ...item, removed: false, keptBecause: error.message }),
        ),
      )
    })
  })
