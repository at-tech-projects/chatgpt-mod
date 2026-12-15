import { Config, Effect, FileSystem, Schedule } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { fileType } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import { automationMarker, markedRecently } from "./automation.ts"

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
 * persistent home is kept while a persistent copy runs, a run folder while its run runs or while
 * it is `recent`, and the legacy automation folders under the root whenever another copy runs.
 */
export const orphanHelpers = (
  root: string,
  temp: string,
  helpers: ReadonlyArray<{ readonly id: number; readonly exe: string }>,
  running: ReadonlyArray<{ readonly run: string | undefined }>,
  recent: ReadonlySet<string>,
) => {
  const persistent = running.some((copy) => copy.run === undefined)
  const runs = new Set(running.flatMap((copy) => (copy.run === undefined ? [] : [copy.run])))
  return helpers.filter(({ exe }) => {
    if (exe.startsWith(root + "/home/")) return !persistent
    if (exe.startsWith(root + "/")) return running.length === 0
    const run = helperRun(temp, exe)
    return run !== undefined && !runs.has(run) && !recent.has(run)
  })
}

/** The disposable run folder under `temp` a helper runs from. */
const helperRun = (temp: string, exe: string) =>
  exe.startsWith(temp + "/") ? exe.slice(temp.length + 1).split("/")[0] : undefined

/** Helpers of one disposable run only. */
export const runHelpers = (
  temp: string,
  run: string,
  helpers: ReadonlyArray<{ readonly id: number; readonly exe: string }>,
) => helpers.filter(({ exe }) => exe.startsWith(temp + "/" + run + "/home/"))

type Helper = { readonly id: number; readonly exe: string }

type Select<E, R> = (
  root: string,
  temp: string,
  helpers: ReadonlyArray<Helper>,
) => Effect.Effect<ReadonlyArray<Helper>, E, R>

const listHelpers = <E, R>(select: Select<E, R>) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const fs = yield* FileSystem.FileSystem
    const { root } = yield* Layout
    const temp = yield* fs.realPath(yield* Config.String("TMPDIR").pipe(Config.withDefault("/tmp")))
    const listing = yield* spawner.string(
      ChildProcess.make("/bin/ps", ["-ww", "-axo", "pid=,comm="]),
    )
    const base = temp.replace(/\/$/u, "")
    return yield* select(root, base, copyHelpers(root, base, listing))
  })

const signal = (name: "TERM" | "KILL", ids: readonly number[]) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    if (ids.length > 0)
      yield* spawner.exitCode(ChildProcess.make("/bin/kill", ["-" + name, ...ids.map(String)]))
  })

/**
 * Ends the selected helpers: TERM, then KILL after four seconds. The selection runs again with
 * each listing, so KILL only reaches a helper that received TERM and is still selected.
 */
const stopSelected = <E, R>(select: Select<E, R>) =>
  Effect.gen(function* () {
    const found = yield* listHelpers(select)
    yield* signal(
      "TERM",
      found.map((p) => p.id),
    )
    const signalled = (p: Helper) => found.some((f) => f.id === p.id && f.exe === p.exe)
    const left = yield* listHelpers(select).pipe(
      Effect.map((now) => now.filter(signalled)),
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
export const stopHelpers = stopSelected((_root, _temp, helpers) => Effect.succeed(helpers))

/** Runs whose marked folder is recent. Their launch may still be starting its copy. */
const recentRuns = (temp: string, helpers: ReadonlyArray<Helper>, now: number) =>
  Effect.gen(function* () {
    const recent = new Set<string>()
    for (const run of new Set(helpers.flatMap(({ exe }) => helperRun(temp, exe) ?? []))) {
      const dir = temp + "/" + run
      // A removed folder has no launch left. Any other doubt keeps the helpers.
      if ((yield* fileType(dir + automationMarker)) !== "File") continue
      if (yield* markedRecently(dir, now).pipe(Effect.orElseSucceed(() => true))) recent.add(run)
    }
    return recent
  })

/**
 * Ends only the helpers no running copy owns. `copies` lists the running copies again after
 * each helper listing, before TERM and before KILL, so a copy started meanwhile keeps its
 * helpers. A recently marked run may still be starting and keeps its helpers too.
 */
export const stopOrphanHelpers = <E, R>(
  copies: Effect.Effect<ReadonlyArray<{ readonly run: string | undefined }>, E, R>,
) =>
  stopSelected((root, temp, helpers) =>
    Effect.gen(function* () {
      const running = yield* copies
      const recent = yield* recentRuns(temp, helpers, Date.now())
      return orphanHelpers(root, temp, helpers, running, recent)
    }),
  )

/** Ends the helpers of one stopped disposable run. */
export const stopRunHelpers = (run: string) =>
  stopSelected((_root, temp, helpers) => Effect.succeed(runHelpers(temp, run, helpers)))
