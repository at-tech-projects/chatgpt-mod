import { Effect, FileSystem, Option, Path, Schema } from "effect"

import { checkDirectory, fileType } from "./registry/files.ts"

class WorktreeConfigError extends Schema.TaggedError<
  WorktreeConfigError,
  { readonly brand: unique symbol }
>()("WorktreeConfigError", { message: Schema.String }) {}

export const refused = (message: string) => new WorktreeConfigError({ message })

const unsafePart = (part: string) =>
  /[. ]$|[<>:"|?*]|\p{Cc}/u.test(part) ||
  /^(?:windowsapps|con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)

/** Reject device names, network paths and traversal before normalization or any file access. */
export const localPath = (input: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const root = path.parse(input).root
    if (
      !path.isAbsolute(input) ||
      /^[\\/]{2}/u.test(input) ||
      (path.sep === "\\" && !/^[a-z]:[\\/]$/iu.test(root)) ||
      input.slice(root.length).split(/[\\/]/u).some(unsafePart)
    ) {
      return yield* refused("expected an absolute, local path without redirects")
    }
    return path.resolve(input)
  })

export const directory = (dir: string, optional = false) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* checkDirectory(dir).pipe(Effect.mapError(() => refused("unsafe directory or link")))
    if (optional && (yield* fileType(dir)) === undefined) return
    if ((yield* fs.realPath(dir)) !== dir) return yield* refused("redirected directory")
  })

export const readRegular = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const info = yield* fs.lstat(file)
    if (
      info.type !== "File" ||
      Option.getOrUndefined(info.nlink) !== 1n ||
      (yield* fs.realPath(file)) !== file
    )
      return yield* refused("expected a regular file without redirects")
    const bytes = yield* fs.readFile(file)
    return yield* Effect.try({
      try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      catch: () => refused("invalid UTF-8"),
    })
  })

const oid = /^(?!0+\r?\n?$)(?:[a-f0-9]{40}|[a-f0-9]{64})\r?\n?$/u

const checkHead = (git: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const head = yield* readRegular(path.join(git, "HEAD"))
    if (oid.test(head)) return
    const branch = /^ref: refs\/heads\/([^\s~^?*\\[\p{Cc}]+)\r?\n?$/u.exec(head)?.[1]
    if (
      branch === undefined ||
      branch.includes("..") ||
      branch.includes("@{") ||
      branch
        .split("/")
        .some(
          (part) =>
            part.length === 0 || part.startsWith(".") || part.endsWith(".lock") || unsafePart(part),
        )
    )
      return yield* refused("invalid Git HEAD")
    // Packed and unborn branches have no loose reference. A loose ref cannot redirect the lookup.
    const ref = path.join(git, "refs", "heads", branch)
    yield* directory(path.dirname(ref), true)
    if ((yield* fileType(ref)) !== undefined && !oid.test(yield* readRegular(ref))) {
      return yield* refused("invalid Git branch reference")
    }
  })

// Inspect metadata only. Git, hooks, filters and configuration includes must never run here.
export const repositoryRoot = (input: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const root = yield* localPath(input)
    if (path.dirname(root) === root) return yield* refused("a drive root cannot be authorized")
    yield* directory(root)
    const git = path.join(root, ".git")
    yield* directory(git)
    for (const name of ["objects", "refs"]) yield* directory(path.join(git, name))
    for (const name of ["objects/info", "refs/heads", "worktrees"]) {
      yield* directory(path.join(git, name), true)
    }
    for (const name of [
      "commondir",
      "gitdir",
      "config.worktree",
      "objects/info/alternates",
      "objects/info/http-alternates",
    ]) {
      if ((yield* fileType(path.join(git, name))) !== undefined) {
        return yield* refused("redirected Git metadata")
      }
    }
    yield* checkHead(git)
    const config = yield* readRegular(path.join(git, "config"))
    if (
      !/^\s*\[core\]/imu.test(config) ||
      /^\s*(?:\[\s*include(?:if)?\b|worktree\b|bare\b(?!\s*=\s*false\s*$))/imu.test(config)
    )
      return yield* refused("expected a non-bare Git root without configuration redirects")
    return root
  })
