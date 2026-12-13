import { CONFIG_ENV, ModConfig, WorktreeRequest } from "@chatgpt-mod/protocol"
import { Config, Effect, FileSystem, Path, Schema } from "effect"

import { fileType } from "../filesystem/paths.ts"
import { Layout } from "../layout.ts"
import { directory, localPath, readRegular, refused, repositoryRoot } from "./repository.ts"

const configLocation = Effect.gen(function* () {
  const path = yield* Path.Path
  const { roamingDataDir } = yield* Layout
  const input = yield* Config.String(CONFIG_ENV).pipe(
    Config.withDefault(path.join(roamingDataDir, "chatgpt-mod", "config.json")),
  )
  const file = yield* localPath(input)
  if (/\.toml$/iu.test(file) || path.dirname(file) === file) {
    return yield* refused("expected the mod configuration file")
  }
  const parent = path.dirname(file)
  yield* directory(parent, true)
  return { file, parent }
})

const readText = (file: string) =>
  Effect.gen(function* () {
    if ((yield* fileType(file)) === undefined) return
    return yield* readRegular(file)
  })

const invalid = () => refused("invalid Mods configuration, refusing to overwrite it")
const decodeDocument = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
)
const readConfig = Effect.gen(function* () {
  const { file, parent } = yield* configLocation
  const text = yield* readText(file)
  const raw = yield* decodeDocument(text ?? "{}").pipe(Effect.mapError(invalid))
  // Validate using the loader's schema, but persist the original object, including unknown keys.
  const config = yield* Schema.decodeEffect(ModConfig)(raw).pipe(Effect.mapError(invalid))
  return { file, parent, text, raw, projects: config.worktreeProjects ?? {} }
})

type Snapshot = Effect.Success<typeof readConfig>
type Projects = Readonly<Record<string, string>>

const publish = (before: Snapshot, worktreeProjects: Projects) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const { file, parent, raw, text } = before
    yield* fs.makeDirectory(parent, { recursive: true })
    yield* directory(parent)
    // Exclusive staging serializes CLI writers without sharing the loader's .partial file.
    const stage = file + ".worktrees.partial"
    const handle = yield* fs.open(stage, { flag: "wx", mode: 0o600 })
    yield* Effect.gen(function* () {
      const json = JSON.stringify({ ...raw, worktreeProjects }, null, 2) + "\n"
      yield* handle.writeAll(new TextEncoder().encode(json))
      yield* handle.sync
      yield* directory(parent)
      if (
        (yield* readRegular(stage)) !== json ||
        (yield* fileType(file + ".partial")) !== undefined ||
        (yield* readText(file)) !== text
      )
        return yield* refused("Mods configuration changed, retry after the other writer finishes")
      yield* fs.rename(stage, file)
    }).pipe(Effect.onError(() => fs.remove(stage, { force: true }).pipe(Effect.orDie)))
  }).pipe(Effect.scoped, Effect.uninterruptible)

export const listProjects = readConfig.pipe(Effect.map(({ projects }) => projects))

export const changeProject = (projectId: string, root?: string) =>
  Effect.gen(function* () {
    if (
      !Schema.is(WorktreeRequest.members[0].fields.projectId)(projectId) ||
      projectId === "__proto__"
    ) {
      return yield* refused("invalid project id")
    }
    const before = yield* readConfig
    const { projects } = before
    const current = Object.hasOwn(projects, projectId) ? projects[projectId] : undefined
    const next = root === undefined ? undefined : yield* repositoryRoot(root)
    if (current === next) return projects
    if (current !== undefined && next !== undefined) {
      return yield* refused("project already authorized for a different root, revoke it first")
    }
    const { [projectId]: _previous, ...others } = projects
    const updated = next === undefined ? others : { ...others, [projectId]: next }
    yield* publish(before, updated)
    return updated
  })
