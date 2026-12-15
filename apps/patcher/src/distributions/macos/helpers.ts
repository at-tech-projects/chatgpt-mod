import { Config, Effect, FileSystem, Schedule } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { Layout } from "../../layout.ts"

/**
 * Helpers started by a copy (the computer-use service, runtimes) are reparented to launchd and
 * can outlive it, holding its CDP port. They run from the copy's own home: the persistent
 * development home or a disposable profile, even one already removed. Never anything else.
 */
// A folder name directly under base, then its home/.
const under = (exe: string, base: string, folder: RegExp) => {
  if (!exe.startsWith(base + "/")) return false
  const [name, home] = exe.slice(base.length + 1).split("/")
  return name !== undefined && folder.test(name) && home === "home"
}

export const copyHelpers = (root: string, temp: string, listing: string) => {
  const inHome = (exe: string) =>
    exe.startsWith(root + "/home/") ||
    under(exe, root, /^automation-[A-Za-z0-9_-]+$/u) ||
    under(exe, temp, /^chatgpt-mod-automation-[A-Za-z0-9_-]+$/u)
  return listing.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(.+)$/u.exec(line)
    const exe = match?.[2]
    const id = Number(match?.[1])
    if (exe === undefined || !Number.isSafeInteger(id) || id <= 1) return []
    return inHome(exe) ? [{ id, exe }] : []
  })
}

/**
 * Helpers that no running copy owns, for a launch next to other copies (docs/adr/0042). The
 * persistent home is kept while a persistent copy runs, a run folder while its run runs, and the
 * legacy automation folders under the root whenever another copy runs.
 */
export const orphanHelpers = (
  root: string,
  temp: string,
  helpers: ReadonlyArray<{ readonly id: number; readonly exe: string }>,
  running: ReadonlyArray<{ readonly run: string | undefined }>,
) => {
  const persistent = running.some((copy) => copy.run === undefined)
  const runs = new Set(running.flatMap((copy) => (copy.run === undefined ? [] : [copy.run])))
  return helpers.filter(({ exe }) => {
    if (exe.startsWith(root + "/home/")) return !persistent
    if (exe.startsWith(root + "/")) return running.length === 0
    const [run] = exe.slice(temp.length + 1).split("/")
    return run !== undefined && !runs.has(run)
  })
}

/** Helpers of one disposable run only. */
export const runHelpers = (
  temp: string,
  run: string,
  helpers: ReadonlyArray<{ readonly id: number; readonly exe: string }>,
) => helpers.filter(({ exe }) => exe.startsWith(temp + "/" + run + "/home/"))

type Select = (
  root: string,
  temp: string,
  helpers: ReadonlyArray<{ readonly id: number; readonly exe: string }>,
) => ReadonlyArray<{ readonly id: number; readonly exe: string }>

const listHelpers = (select: Select) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const fs = yield* FileSystem.FileSystem
    const { root } = yield* Layout
    const temp = yield* fs.realPath(yield* Config.String("TMPDIR").pipe(Config.withDefault("/tmp")))
    const listing = yield* spawner.string(
      ChildProcess.make("/bin/ps", ["-ww", "-axo", "pid=,comm="]),
    )
    const base = temp.replace(/\/$/u, "")
    return select(root, base, copyHelpers(root, base, listing))
  })

const signal = (name: "TERM" | "KILL", ids: readonly number[]) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    if (ids.length > 0)
      yield* spawner.exitCode(ChildProcess.make("/bin/kill", ["-" + name, ...ids.map(String)]))
  })

/** Ends the selected helpers: TERM, then KILL after four seconds. */
const stopSelected = (select: Select) =>
  Effect.gen(function* () {
    const found = yield* listHelpers(select)
    yield* signal(
      "TERM",
      found.map((p) => p.id),
    )
    const left = yield* listHelpers(select).pipe(
      Effect.repeat({
        schedule: Schedule.spaced("200 millis"),
        until: (now) => now.length === 0,
        times: 20,
      }),
    )
    yield* signal(
      "KILL",
      left.map((p) => p.id),
    )
    return found.map((p) => p.id)
  })

/** Ends the helpers left by stopped copies, once no copy runs. */
export const stopHelpers = stopSelected((_root, _temp, helpers) => helpers)

/** Ends only the helpers no running copy owns. */
export const stopOrphanHelpers = (running: ReadonlyArray<{ readonly run: string | undefined }>) =>
  stopSelected((root, temp, helpers) => orphanHelpers(root, temp, helpers, running))

/** Ends the helpers of one stopped disposable run. */
export const stopRunHelpers = (run: string) =>
  stopSelected((_root, temp, helpers) => runHelpers(temp, run, helpers))
