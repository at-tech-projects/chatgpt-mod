import { mentionsPath } from "@chatgpt-mod/protocol"
import { Effect, FileSystem, Option, Path } from "effect"

import { Layout } from "../../layout.ts"
import { readManifest } from "./manifest.ts"
import { type AppProcess, AppProcesses } from "./processes.ts"
import { repairCodexConfigQuietly } from "./shared-config.ts"

type PruneKind = "old-version" | "partial-copy" | "test-home" | "test-user-data"

export interface PruneCandidate {
  readonly kind: PruneKind
  readonly path: string
  readonly bytes: number
  /** Why the folder is kept; null when it can be removed. */
  readonly keptBecause: string | null
  /** With --yes: whether the folder was removed, and the error when it was not. */
  readonly removed?: boolean
  readonly error?: string
}

/** Homes made with CHATGPT_MOD_HOME=chatgpt-mod-<name> for tests (and their user data). */
const TEST_HOME = /^chatgpt-mod-[\w.-]+$/iu

const normal = (dir: string) => dir.replaceAll("/", "\\").replace(/\\+$/u, "").toLowerCase()

const baseName = (file: string) => file.replace(/^.*[\\/]/u, "")

const isInside = (child: string, parent: string) =>
  normal(child) === normal(parent) || normal(child).startsWith(`${normal(parent)}\\`)

interface KeepContext {
  /** Folders of the current install that must survive (copy, profile, loader, plugins). */
  readonly protectedDirs: ReadonlyArray<string>
  readonly processes: ReadonlyArray<AppProcess>
  /** ~/.codex/config.toml, after repair; null when there is none. */
  readonly codexConfig: string | null
}

/** Null when nothing uses the folder any more; otherwise the reason to keep it. */
export const reasonToKeep = (dir: string, context: KeepContext): string | null => {
  if (normal(dir).includes("\\windowsapps")) return "under WindowsApps"
  const guarded = context.protectedDirs.find((protectedDir) => isInside(protectedDir, dir))
  if (guarded !== undefined) return `holds ${guarded}, used by the current install`
  const running = context.processes.filter((process) => isInside(process.path, dir))
  if (running.length > 0) {
    const names = running.map((process) => `${baseName(process.path)} (${process.id})`)
    return `in use by ${names.join(", ")}`
  }
  if (context.codexConfig !== null && mentionsPath(context.codexConfig, dir)) {
    return "named in ~/.codex/config.toml"
  }
  return null
}

const children = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const names = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []))
    return names.map((name) => ({ name, path: path.join(dir, name) }))
  })

/**
 * Folders prune may remove: copies of other Codex versions next to the current one, copies whose
 * install was interrupted, and test homes chatgpt-mod-<name> with their user data.
 */
const findCandidates = Effect.gen(function* () {
  const layout = yield* Layout
  const manifest = yield* readManifest(layout.manifestFile)
  const current = Option.map(manifest, (installed) => installed.appDir)
  const versions = Option.isNone(current)
    ? []
    : (yield* children(layout.root))
        .filter((entry) => entry.name.startsWith("app-") && !isInside(entry.path, current.value))
        .map((entry) => ({
          kind: entry.name.endsWith(".partial")
            ? ("partial-copy" as const)
            : ("old-version" as const),
          path: entry.path,
        }))
  const homes = (yield* children(layout.localDataDir))
    .filter((entry) => TEST_HOME.test(entry.name) && !isInside(layout.root, entry.path))
    .map((entry) => ({ kind: "test-home" as const, path: entry.path }))
  const userData = (yield* children(layout.roamingDataDir))
    .filter((entry) => TEST_HOME.test(entry.name) && !isInside(layout.pluginsDir, entry.path))
    .map((entry) => ({ kind: "test-user-data" as const, path: entry.path }))
  return { candidates: [...versions, ...homes, ...userData], current }
})

/** Total size of the files under a folder; unreadable entries count for nothing. */
const sizeOf = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const entries = yield* fs
      .readDirectory(dir, { recursive: true })
      .pipe(Effect.orElseSucceed(() => []))
    const sizes = yield* Effect.forEach(
      entries,
      (entry) =>
        fs.stat(path.join(dir, entry)).pipe(
          Effect.map((info) => (info.type === "File" ? Number(info.size) : 0)),
          Effect.orElseSucceed(() => 0),
        ),
      { concurrency: 32 },
    )
    return sizes.reduce((total, size) => total + size, 0)
  })

const readCodexConfig = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const file = (yield* Layout).codexConfigFile
  if (!(yield* fs.exists(file))) return null
  return yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => null))
})

const remove = (candidate: PruneCandidate) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.remove(candidate.path, { recursive: true }).pipe(
      Effect.as({ ...candidate, removed: true }),
      Effect.catch((error) =>
        Effect.succeed({ ...candidate, removed: false, error: error.message }),
      ),
    )
  })

const formatBytes = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`

/**
 * Lists, and with apply removes, the patched copies nothing uses any more (docs/specs/patcher.md).
 * ~/.codex/config.toml is repaired first, then a folder is kept while a process runs from it,
 * config.toml names it or it holds the current install. Without apply nothing is deleted.
 */
export const prune = (options: { readonly apply: boolean }) =>
  Effect.gen(function* () {
    const layout = yield* Layout
    yield* repairCodexConfigQuietly
    const { candidates, current } = yield* findCandidates
    const context: KeepContext = {
      protectedDirs: [
        ...Option.toArray(current),
        layout.profileDir,
        layout.loaderDir,
        layout.pluginsDir,
      ],
      processes: yield* (yield* AppProcesses).listAll,
      codexConfig: yield* readCodexConfig,
    }
    const planned = yield* Effect.forEach(candidates, (candidate) =>
      sizeOf(candidate.path).pipe(
        Effect.map((bytes): PruneCandidate => ({
          ...candidate,
          bytes,
          keptBecause: reasonToKeep(candidate.path, context),
        })),
      ),
    )
    const results = options.apply
      ? yield* Effect.forEach(planned, (candidate) =>
          candidate.keptBecause === null ? remove(candidate) : Effect.succeed(candidate),
        )
      : planned
    const freeable = results
      .filter((candidate) => candidate.keptBecause === null && candidate.removed !== false)
      .reduce((total, candidate) => total + candidate.bytes, 0)
    return {
      applied: options.apply,
      [options.apply ? "freed" : "wouldFree"]: formatBytes(freeable),
      candidates: results,
    }
  })
