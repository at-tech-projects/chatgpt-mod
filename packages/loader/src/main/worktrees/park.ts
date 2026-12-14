import { lstat, mkdir, rename, stat } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, sep } from "node:path"

import { Effect } from "effect"

import { createDirectory, unavailable } from "./files.ts"
import { git } from "./git.ts"
import { activeCheckout, entries, type Lease, listed } from "./shelve.ts"

const dirty = () => "Dirty" as const

// Entries Git ignores. A directory that matches a pattern is one entry, ending with a slash.
const ignoredEntries = ({ run, cwd }: Lease) =>
  Effect.gen(function* () {
    const status = yield* git(
      run,
      cwd,
      "status",
      "--porcelain=v1",
      "-z",
      "--ignored=matching",
      "--untracked-files=all",
      "--ignore-submodules=none",
    )
    if (status !== "" && !status.endsWith("\0")) return yield* Effect.fail(dirty())
    return entries(status)
      .filter((line) => line.startsWith("!! "))
      .map((line) => line.slice(3))
  })

const inside = (cwd: string, path: string) => {
  const relation = relative(cwd, join(cwd, path))
  return (
    relation !== "" &&
    !isAbsolute(relation) &&
    relation !== ".." &&
    !relation.startsWith(".." + sep)
  )
}

const exists = (path: string) =>
  Effect.tryPromise({ try: () => lstat(path), catch: () => "Missing" as const }).pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  )

// A new folder per request, next to the checkouts. Never reused, so no rename can overwrite.
const freshFolder = (base: string, slot: string) =>
  Effect.gen(function* () {
    yield* createDirectory(base)
    for (let attempt = 1; attempt <= 100; attempt++) {
      const folder = join(base, slot + "-" + String(attempt))
      const created = yield* Effect.result(createDirectory(folder, true))
      if (created._tag === "Success") return folder
    }
    return yield* Effect.fail(unavailable())
  })

const sameVolume = (a: string, b: string) =>
  Effect.tryPromise({
    try: async () => (await stat(a)).dev === (await stat(b)).dev,
    catch: unavailable,
  })

/**
 * Move every entry ignored by Git out of an at-rest agent's checkout, into a new folder under
 * the worktrees directory. Entries are renamed one by one on the same volume. Nothing is
 * deleted. A failed rename stops with Dirty: moved entries stay in the folder, others in place.
 */
export const parkIgnored = (lease: Lease) =>
  Effect.gen(function* () {
    const { cwd, receipt } = lease
    yield* activeCheckout(lease)
    const found = yield* ignoredEntries(lease)
    if (found.length === 0) return { _tag: "Parked", parked: null } as const
    const paths = found.map((path) => path.replace(/\/$/u, ""))
    if (paths.some((path) => path === "" || !inside(cwd, path))) return yield* Effect.fail(dirty())
    const base = join(dirname(dirname(cwd)), "codex-mod-ignored")
    yield* createDirectory(base)
    if (!(yield* sameVolume(cwd, base))) return yield* Effect.fail(dirty())
    const folder = yield* freshFolder(base, receipt.slot)
    for (const path of paths) {
      const from = join(cwd, path)
      const to = join(folder, path)
      if (yield* exists(to)) return yield* Effect.fail(dirty())
      yield* Effect.tryPromise({
        try: async () => {
          await mkdir(dirname(to), { recursive: true, mode: 0o700 })
          await rename(from, to)
        },
        catch: dirty,
      })
    }
    if ((yield* ignoredEntries(lease)).length > 0) return yield* Effect.fail(dirty())
    const { paths: shown, total } = listed(found)
    return { _tag: "Parked", parked: { path: folder, entries: shown, total } } as const
  })
