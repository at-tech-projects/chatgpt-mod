import { Effect, FileSystem, Path, Schema } from "effect"

const PluginPackage = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.String,
    chatgptMod: Schema.optionalKey(
      Schema.Struct({ id: Schema.String, name: Schema.String, entry: Schema.String }),
    ),
  }),
)

export interface PluginWorkspace {
  readonly dir: string
  readonly id: string
  readonly name: string
  readonly version: string
  readonly entryFile: string
}

/** Workspaces whose package.json declares a "chatgptMod" plugin entry. */
export const pluginWorkspaces = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const found: Array<PluginWorkspace> = []
    for (const group of ["plugins", "plugins/examples", "apps"]) {
      if (!(yield* fs.exists(path.join(root, group)))) continue
      for (const name of yield* fs.readDirectory(path.join(root, group))) {
        const dir = path.join(root, group, name)
        const manifest = path.join(dir, "package.json")
        if (!(yield* fs.exists(manifest))) continue
        const pkg = yield* Schema.decodeEffect(PluginPackage)(yield* fs.readFileString(manifest))
        if (pkg.chatgptMod === undefined) continue
        const { id, name: pluginName, entry } = pkg.chatgptMod
        found.push({
          dir,
          id,
          name: pluginName,
          version: pkg.version,
          entryFile: path.join(dir, entry),
        })
      }
    }
    return found
  })
