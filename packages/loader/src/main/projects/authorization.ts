import { ModConfig, type WorktreeAccessRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"
import type { WebContents } from "electron"

import { hasPagePlugin } from "../electron/bridge.ts"
import { localPath } from "../persistence/local-path.ts"
import { readStorageConfig, readStorageFile } from "../persistence/storage-files.ts"

const decodeConfig = Schema.decodeUnknownEffect(Schema.fromJsonString(ModConfig))
const decodeDocument = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
)
const decodeSettings = Schema.decodeUnknownEffect(ModConfig)
const unavailable = () => "Unavailable" as const

export const authorizePlugin = (file: string, sender: WebContents, plugin: string) =>
  readStorageConfig(file).pipe(
    Effect.flatMap(decodeConfig),
    Effect.mapError(unavailable),
    Effect.filterOrFail(
      (config) => hasPagePlugin(sender, plugin) && config.plugins[plugin]?.enabled !== false,
      () => "PermissionDenied" as const,
    ),
  )

const projectRoot = (projects: ModConfig["worktreeProjects"], projectId: string) =>
  projects && Object.hasOwn(projects, projectId) ? projects[projectId] : undefined

export const authorizeWorktreeRoot = (
  file: string,
  sender: WebContents,
  plugin: string,
  projectId: string,
) =>
  authorizePlugin(file, sender, plugin).pipe(
    Effect.map(({ worktreeProjects }) => projectRoot(worktreeProjects, projectId)),
    Effect.filterOrFail(
      (root): root is string => root !== undefined && localPath(root),
      () => "PermissionDenied" as const,
    ),
  )

export const readGrantSnapshot = (
  file: string,
  sender: WebContents,
  request: WorktreeAccessRequest,
) =>
  Effect.gen(function* () {
    if (!hasPagePlugin(sender, request.plugin) || request.projectId === "__proto__")
      return yield* Effect.fail(unavailable())
    const text = yield* readStorageFile(file)
    const raw = yield* decodeDocument(text ?? "{}")
    const settings = yield* decodeSettings(raw)
    if (settings.plugins[request.plugin]?.enabled === false)
      return yield* Effect.fail(unavailable())
    const projects = settings.worktreeProjects ?? {}
    return { raw, text, projects, previous: projectRoot(projects, request.projectId) }
  }).pipe(Effect.mapError(unavailable))
