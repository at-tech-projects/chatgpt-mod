import { createHash } from "node:crypto"
import { open, readdir } from "node:fs/promises"
import { join } from "node:path"

import type { WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

import { digest } from "../persistence/digest.ts"
import { windowsName } from "../persistence/local-path.ts"
import { readStorageFile } from "../persistence/storage-files.ts"
import { conflict, fileVersion, oid, unavailable, versionOf } from "./files.ts"
import { checkIndex, git, type Git, type Target } from "./git.ts"

const denied = () => "PermissionDenied" as const
const dirty = () => "Dirty" as const
const policy = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      plugin: Schema.NonEmptyString,
      projectId: Schema.NonEmptyString,
      paths: Schema.Array(Schema.NonEmptyString).check(Schema.isBetweenLength(1, 32)),
    }),
  ),
  { onExcessProperty: "error" },
)

const restricted =
  /^(?:\.|node_modules$|dist$|build$|coverage$|vendor$|secrets?|credentials?|passwords?|tokens?(?:\.|$)|id_(?:rsa|ed25519|ecdsa|dsa))|\.(?:key|pem|pfx|p12|crt|kdbx|env|token|db|sqlite|log)$/iu

const safePath = (path: string) =>
  path.length <= 512 &&
  path
    .split("/")
    .every(
      (part) =>
        /^[a-zA-Z0-9_][a-zA-Z0-9_. -]*$/u.test(part) && windowsName(part) && !restricted.test(part),
    )

// A file and a directory cannot share a Windows name, even via different casing.
export const unambiguous = (paths: Iterable<string>) => {
  const names = new Map<string, string>()
  for (const path of paths) {
    let prefix = ""
    for (const part of path.split("/")) {
      prefix += part
      const key = prefix.toLowerCase()
      const name = prefix === path ? prefix : prefix + "/"
      const previous = names.get(key)
      if (previous !== undefined && (previous !== name || prefix === path)) return false
      names.set(key, name)
      prefix += "/"
    }
  }
  return true
}

export const safePaths = (paths: readonly string[], allowed?: readonly string[] | null) =>
  paths.every((path) => safePath(path) && allowed?.includes(path) !== false) && unambiguous(paths)

export const authorized = (
  common: string,
  request: Pick<WorktreeRequest, "plugin" | "projectId">,
) =>
  Effect.gen(function* () {
    const raw = yield* readStorageFile(join(common, "codex-mod-commits.json"))
    if (raw === undefined) return null
    const rule = yield* policy(raw)
    if (
      rule.plugin !== request.plugin ||
      rule.projectId !== request.projectId ||
      !safePaths(rule.paths)
    )
      return yield* Effect.fail(denied())
    return rule.paths
  }).pipe(Effect.mapError(denied))

/** Configured hooks may have arbitrary names. core.hooksPath only covers filesystem hooks. */
export const unsafeConfig =
  /^(?:hook\..*\.(?:command|event)$|filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..*\.promisor$|core\.(?:sparsecheckout|splitindex)$)/iu

const safeConfig = ({ run, cwd }: Target) =>
  Effect.gen(function* () {
    const keys = yield* git(run, cwd, "config", "--list", "--name-only", "-z")
    if (keys.split("\0").some((key) => unsafeConfig.test(key))) return yield* Effect.fail(denied())
  })

const trackedFiles = ({ run, cwd }: Target) =>
  Effect.gen(function* () {
    const entries = yield* git(run, cwd, "ls-files", "--stage", "-z")
    const tracked = new Map<string, { mode: string; blob: string }>()
    if (entries === "") return tracked
    if (!entries.endsWith("\0")) return yield* Effect.fail(dirty())
    for (const entry of entries.slice(0, -1).split("\0")) {
      const [, mode, blob, path] =
        /^(100644|100755) ([a-f0-9]+) 0\t([^\p{Cc}\uFFFD]+)$/u.exec(entry) ?? []
      if (
        mode === undefined ||
        blob === undefined ||
        !oid.test(blob) ||
        path === undefined ||
        tracked.has(path)
      )
        return yield* Effect.fail(dirty())
      tracked.set(path, { mode, blob })
    }
    return tracked
  })

const changes = (target: Target, allowed: readonly string[] | null) =>
  Effect.gen(function* () {
    const { run, cwd } = target
    const tracked = yield* trackedFiles(target)
    const status = yield* git(
      run,
      cwd,
      "status",
      "--porcelain=v1",
      "--no-renames",
      "-z",
      "--untracked-files=all",
      "--ignored",
      "--ignore-submodules=all",
    )
    if (!status.endsWith("\0")) return yield* Effect.fail(dirty())
    const lines = status.slice(0, -1).split("\0")
    if (lines.length > 32) return yield* Effect.fail(denied())
    const paths = lines.map((line) => line.slice(3))
    if (!safePaths(paths, allowed)) return yield* Effect.fail(denied())
    const files = []
    for (const line of lines.toSorted()) {
      const path = line.slice(3)
      const original = tracked.get(path)
      if (line.slice(0, 3) !== (original === undefined ? "?? " : " M "))
        return yield* Effect.fail(dirty())
      files.push({ path, mode: original?.mode ?? "100644", previous: original?.blob })
    }
    const added = files.filter(({ previous }) => previous === undefined).map(({ path }) => path)
    if (!unambiguous([...tracked.keys(), ...added])) return yield* Effect.fail(conflict())
    return files
  })

// A case-only rename can still be reported under the old index spelling on Windows.
const exactFile = (cwd: string, path: string) =>
  Effect.gen(function* () {
    let file = cwd
    for (const part of path.split("/")) {
      const directory = file
      const entries = yield* Effect.tryPromise({
        try: () => readdir(directory, { withFileTypes: true }),
        catch: unavailable,
      })
      const entry = entries.find((item) => item.name === part)
      if (!entry || entry.isSymbolicLink()) return yield* Effect.fail(conflict())
      file = join(file, part)
    }
    return file
  })

const contents = (cwd: string, path: string) =>
  Effect.gen(function* () {
    const file = yield* exactFile(cwd, path)
    const before = yield* fileVersion(file)
    const bytes = yield* Effect.tryPromise({
      try: async () => {
        const handle = await open(file, "r")
        try {
          const stat = await handle.stat({ bigint: true })
          if (versionOf(stat) !== before || stat.size > 512n * 1024n) return null
          const size = Number(stat.size)
          const data = new Uint8Array(size + 1)
          const { bytesRead } = await handle.read(data)
          const content = data.subarray(0, bytesRead)
          if (bytesRead !== size || content.includes(0)) return null
          new TextDecoder("utf-8", { fatal: true }).decode(content)
          return content
        } finally {
          await handle.close()
        }
      },
      catch: unavailable,
    })
    if (!bytes) return yield* Effect.fail(denied())
    if (before !== (yield* fileVersion(file))) return yield* Effect.fail(conflict())
    return { bytes, version: before }
  })

const checkFilters = (target: Target, paths: readonly string[]) =>
  Effect.gen(function* () {
    // Status marks only untracked ignored files. Apply project exclusions to tracked edits too.
    const ignored = yield* git(
      target.run,
      target.cwd,
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--",
      ...paths,
    )
    if (ignored !== "") return yield* Effect.fail(denied())
    const input = new TextEncoder().encode(paths.join("\0") + "\0")
    const feed: Git = (args) => target.run(args, { input })
    const attrs = yield* git(feed, target.cwd, "check-attr", "-z", "--stdin", "filter")
    if (attrs !== paths.map((path) => path + "\0filter\0unspecified\0").join(""))
      return yield* Effect.fail(denied())
  })

export type WriteRequest = Extract<WorktreeRequest, { _tag: "PreviewCommit" | "Commit" }>

export const snapshot = (
  target: Target,
  admin: string,
  request: WriteRequest,
  binding: string,
  locked = false,
) =>
  Effect.gen(function* () {
    const allowed = yield* authorized(target.common, request)
    yield* safeConfig(target)
    const index = yield* fileVersion(join(admin, "index"))
    yield* checkIndex(target, admin, locked)
    const files = yield* changes(target, allowed)
    const paths = files.map(({ path }) => path)
    yield* checkFilters(target, paths)
    const entries = []
    const hash = createHash("sha256")
    hash.update(digest(binding, request.base, index, JSON.stringify(allowed)))
    for (const { path, mode, previous } of files) {
      const { bytes, version } = yield* contents(target.cwd, path)
      hash.update(
        digest(
          path,
          mode,
          previous ?? "",
          version,
          createHash("sha256").update(bytes).digest("hex"),
        ),
      )
      entries.push({ path, mode, previous, bytes, version })
    }
    if ((yield* fileVersion(join(admin, "index"))) !== index) return yield* Effect.fail(conflict())
    const fingerprint = hash.digest("hex")
    if (request._tag === "Commit" && request.fingerprint !== fingerprint)
      return yield* Effect.fail(conflict())
    return { entries, paths, fingerprint }
  })
