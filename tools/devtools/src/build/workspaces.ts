import { PluginId } from "@chatgpt-mod/protocol"
import { Effect, FileSystem, Path, Schema } from "effect"

import { BuildError } from "./bundle.ts"

const PluginPackage = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.String,
    chatgptMod: Schema.optionalKey(
      Schema.Struct({
        id: PluginId,
        name: Schema.String,
        entry: Schema.String,
        bundled: Schema.optionalKey(Schema.Boolean),
      }),
    ),
  }),
)

export interface PluginWorkspace {
  readonly dir: string
  readonly example: boolean
  readonly bundled: boolean
  readonly id: string
  readonly name: string
  readonly version: string
  readonly entryFile: string
}

const distribution = (group: string, name: string, bundled?: boolean) => ({
  example: group === "plugins/examples" || (group === "apps" && name === "preview"),
  bundled: group !== "plugins" || bundled === true,
})

/** Workspaces whose package.json declares a "chatgptMod" plugin entry. */
export const pluginWorkspaces = (
  root: string,
  groups: readonly string[] = ["plugins", "plugins/examples", "apps"],
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const found: Array<PluginWorkspace> = []
    for (const group of groups) {
      const base = path.join(root, group)
      if (!(yield* fs.exists(base))) continue
      if ((yield* fs.lstat(base)).type !== "Directory")
        return yield* new BuildError({ target: group, message: `Expected a directory: ${group}` })
      const entries = (yield* fs.readDirectory(base)).filter(
        (name) => name !== "node_modules" && !(group === "plugins" && name === "examples"),
      )
      for (const name of entries) {
        const dir = path.join(base, name)
        if ((yield* fs.lstat(dir)).type !== "Directory") continue
        const manifest = path.join(dir, "package.json")
        if (!(yield* fs.exists(manifest))) continue
        if ((yield* fs.lstat(manifest)).type !== "File")
          return yield* new BuildError({ target: name, message: `Unsafe manifest: ${manifest}` })
        const pkg = yield* Schema.decodeEffect(PluginPackage)(yield* fs.readFileString(manifest))
        if (pkg.chatgptMod === undefined) continue
        const { id, name: pluginName, entry } = pkg.chatgptMod
        if (found.some((plugin) => plugin.id === id)) {
          return yield* new BuildError({ target: id, message: `duplicate plugin id: ${id}` })
        }
        found.push({
          dir,
          ...distribution(group, name, pkg.chatgptMod.bundled),
          id,
          name: pluginName,
          version: pkg.version,
          entryFile: path.join(dir, entry),
        })
      }
    }
    return found
  })
