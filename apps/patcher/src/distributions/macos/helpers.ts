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

const listHelpers = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const fs = yield* FileSystem.FileSystem
  const { root } = yield* Layout
  const temp = yield* fs.realPath(yield* Config.String("TMPDIR").pipe(Config.withDefault("/tmp")))
  const listing = yield* spawner.string(ChildProcess.make("/bin/ps", ["-ww", "-axo", "pid=,comm="]))
  return copyHelpers(root, temp.replace(/\/$/u, ""), listing)
})

const signal = (name: "TERM" | "KILL", ids: readonly number[]) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    if (ids.length > 0)
      yield* spawner.exitCode(ChildProcess.make("/bin/kill", ["-" + name, ...ids.map(String)]))
  })

/** Ends the helpers left by a stopped copy: TERM, then KILL after four seconds. */
export const stopHelpers = Effect.gen(function* () {
  const found = yield* listHelpers
  yield* signal(
    "TERM",
    found.map((p) => p.id),
  )
  const left = yield* listHelpers.pipe(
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
