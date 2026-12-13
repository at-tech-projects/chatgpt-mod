import { open, rename, unlink } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"

import { ModConfig, type WorktreeAccessReply, WorktreeAccessRequest } from "@chatgpt-mod/protocol"
import { Effect, Option, Schema, Semaphore } from "effect"
import type { WebContents } from "electron"

import { confirmWorktreeAccess, hasPagePlugin, pageIdentity } from "./electron.ts"
import { readStorageFile } from "./storage-files.ts"
import {
  absent,
  canonical,
  conflict,
  digest,
  identity,
  localPath,
  samePath,
  unavailable,
} from "./worktree-files.ts"
import { repository, runGit } from "./worktree-git.ts"

const decode = Schema.decodeUnknownEffect(WorktreeAccessRequest, { onExcessProperty: "error" })
const document = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
)
const config = Schema.decodeUnknownEffect(ModConfig)
const notRepository = () => "NotRepository" as const

// Before consent, inspect plain metadata only. Never search ancestor repositories.
const candidate = (cwd: string) =>
  Effect.gen(function* () {
    if (!localPath(cwd) || /(?:^|[\\/])windowsapps(?:[\\/]|$)|[\p{Cf}\p{Zl}\p{Zp}]/iu.test(cwd))
      return yield* Effect.fail(notRepository())
    const root = yield* canonical(resolve(cwd))
    if (dirname(root) === root) return yield* Effect.fail(notRepository())
    const git = join(root, ".git")
    const id = digest(yield* identity(root), yield* identity(git))
    for (const dir of ["objects", "refs"]) yield* identity(join(git, dir))
    for (const dir of ["objects/info", "refs/heads", "worktrees"]) {
      const path = join(git, dir)
      if (!(yield* absent(path))) yield* identity(path)
    }
    for (const name of [
      "commondir",
      "gitdir",
      "config.worktree",
      "objects/info/alternates",
      "objects/info/http-alternates",
    ]) {
      if (!(yield* absent(join(git, name)))) return yield* Effect.fail(notRepository())
    }
    const text = yield* readStorageFile(join(git, "config"))
    if (
      text === undefined ||
      !/^\s*\[core\]/imu.test(text) ||
      /^\s*(?:\[\s*include(?:if)?\b|worktree\b|bare\b(?!\s*=\s*false\s*$))/imu.test(text)
    )
      return yield* Effect.fail(notRepository())
    yield* identity(join(git, "HEAD"), true)
    return { root, id: digest(id, text) }
  }).pipe(Effect.mapError(notRepository))

const snapshot = (file: string, sender: WebContents, request: WorktreeAccessRequest) =>
  Effect.gen(function* () {
    if (!hasPagePlugin(sender, request.plugin) || request.projectId === "__proto__")
      return yield* Effect.fail(unavailable())
    const text = yield* readStorageFile(file)
    const raw = yield* document(text ?? "{}")
    const settings = yield* config(raw)
    if (settings.plugins[request.plugin]?.enabled === false)
      return yield* Effect.fail(unavailable())
    const projects = settings.worktreeProjects ?? {}
    const previous = Object.hasOwn(projects, request.projectId)
      ? projects[request.projectId]
      : undefined
    return { raw, text, projects, previous }
  }).pipe(Effect.mapError(unavailable))

// Use the CLI writer's exclusive stage and the settings writer's in-process lock.
const publish = (file: string, text: string, unchanged: Effect.Effect<boolean, string>) =>
  Effect.gen(function* () {
    const stage = file + ".worktrees.partial"
    yield* identity(dirname(file))
    const handle = yield* Effect.tryPromise({
      try: () => open(stage, "wx", 0o600),
      catch: conflict,
    })
    yield* Effect.gen(function* () {
      yield* Effect.tryPromise({
        try: async () => {
          try {
            await handle.writeFile(text, "utf8")
            await handle.sync()
          } finally {
            await handle.close()
          }
        },
        catch: unavailable,
      })
      if (
        (yield* readStorageFile(stage)) !== text ||
        !(yield* absent(file + ".partial")) ||
        !(yield* unchanged)
      )
        return yield* Effect.fail(conflict())
      yield* Effect.tryPromise({ try: () => rename(stage, file), catch: unavailable })
    }).pipe(Effect.onError(() => Effect.ignore(Effect.tryPromise(() => unlink(stage)))))
  }).pipe(Effect.uninterruptible)

const grant = (
  file: string,
  sender: WebContents,
  request: WorktreeAccessRequest,
  writes: Semaphore.Semaphore,
) =>
  Effect.gen(function* () {
    const page = pageIdentity(sender)
    const before = yield* snapshot(file, sender, request)
    const repo = yield* candidate(request.cwd)
    if (before.previous !== undefined)
      return samePath(before.previous, repo.root) ? ("Available" as const) : ("Conflict" as const)
    if (page !== pageIdentity(sender)) return yield* Effect.fail(conflict())
    if (!(yield* confirmWorktreeAccess(sender, request.plugin, repo.root)))
      return "Cancelled" as const
    if (page !== pageIdentity(sender) || (yield* candidate(request.cwd)).id !== repo.id)
      return yield* Effect.fail(conflict())
    // Verify that HEAD resolves to an actual commit before persisting a grant.
    yield* repository(runGit, repo.root).pipe(Effect.mapError(notRepository))
    const unchanged = Effect.gen(function* () {
      const latest = yield* snapshot(file, sender, request)
      return latest.text === before.text && page === pageIdentity(sender)
    })
    const worktreeProjects = { ...before.projects, [request.projectId]: repo.root }
    const json = JSON.stringify({ ...before.raw, worktreeProjects }, null, 2) + "\n"
    yield* publish(file, json, unchanged).pipe(Semaphore.withPermit(writes))
    return "Available" as const
  })

export const worktreeAccessHandler = (file: string, writes: Semaphore.Semaphore) => {
  const dialogs = Semaphore.makeUnsafe(1)
  return (payload: unknown, sender: WebContents): Effect.Effect<WorktreeAccessReply> =>
    decode(payload).pipe(
      Effect.flatMap((request) => grant(file, sender, request, writes)),
      dialogs.withPermitsIfAvailable(1),
      Effect.map(Option.getOrElse(() => "Conflict" as const)),
      Effect.catch((error) =>
        Effect.succeed<WorktreeAccessReply>(
          error === "NotRepository" || error === "Conflict" ? error : ("Unavailable" as const),
        ),
      ),
      Effect.catchDefect(() => Effect.succeed<WorktreeAccessReply>("Unavailable")),
    )
}
