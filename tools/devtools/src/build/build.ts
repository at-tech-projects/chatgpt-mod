import {
  LOADER_FILE,
  PLUGIN_MANIFEST_FILE,
  PLUGIN_RENDERER_FILE,
  type PluginManifest,
  PRELOAD_FILE,
  PROTOCOL_VERSION,
  RENDERER_HOST_FILE,
} from "@chatgpt-mod/protocol"
import { Effect, FileSystem, Path } from "effect"

import { type PluginWorkspace, pluginWorkspaces } from "../plugins/discovery.ts"
import { bundle } from "./bundle.ts"
import { effectImportMetaPlugin } from "./import-meta.ts"
import { writeRegistry } from "./registry.ts"
import { pluginEntryPlugin, sharedExports, sharedModulesPlugin } from "./shared-modules.ts"

const browser = {
  target: "browser",
  format: "iife",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
} as const

/**
 * loader.cjs (Electron main process, CommonJS), preload.cjs (sandboxed session preload) and
 * renderer-host.js (IIFE with shared modules).
 */
const buildLoader = (loaderDir: string, outdir: string, examples: string[]) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    yield* bundle("loader", {
      entrypoints: [path.join(loaderDir, "src", "main", "index.ts")],
      outdir,
      naming: LOADER_FILE,
      define: { __CHATGPT_MOD_EXAMPLE_IDS__: JSON.stringify(examples) },
      target: "node",
      format: "cjs",
      external: ["electron"],
      plugins: [effectImportMetaPlugin],
    })
    yield* bundle("preload", {
      entrypoints: [path.join(loaderDir, "src", "preload", "index.ts")],
      outdir,
      naming: PRELOAD_FILE,
      target: "browser",
      format: "cjs",
      external: ["electron"],
      minify: { whitespace: true, syntax: true },
    })
    yield* bundle("renderer host", {
      ...browser,
      minify: { whitespace: true, syntax: true },
      plugins: [effectImportMetaPlugin],
      entrypoints: [path.join(loaderDir, "src", "renderer", "index.ts")],
      outdir,
      naming: RENDERER_HOST_FILE,
    })
  })

/** plugins/<id>/renderer.js (IIFE reading shared modules from the host) and plugin.json. */
const buildPlugin = (
  plugin: PluginWorkspace,
  outdir: string,
  shared: ReadonlyMap<string, ReadonlyArray<string>>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* bundle(plugin.id, {
      ...browser,
      entrypoints: [`plugin-entry:${plugin.id}`],
      outdir,
      naming: PLUGIN_RENDERER_FILE,
      plugins: [
        sharedModulesPlugin(shared),
        pluginEntryPlugin(plugin.id, plugin.entryFile, plugin.dir),
      ],
    })
    const manifest: PluginManifest = {
      id: plugin.id,
      name: plugin.name,
      version: plugin.version,
      protocol: PROTOCOL_VERSION,
    }
    yield* fs.writeFileString(
      path.join(outdir, PLUGIN_MANIFEST_FILE),
      `${JSON.stringify(manifest, null, 2)}\n`,
    )
  })

/** Builds dist/ (or `outDir`): the loader, the renderer host and every plugin workspace. */
export const buildAll = (root: string, outDir?: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const loaderDir = path.join(root, "packages", "loader")
    const dist = outDir ?? path.join(root, "dist")
    const plugins = yield* pluginWorkspaces(root)
    const examples = plugins
      .filter((plugin) => plugin.example)
      .map((plugin) => plugin.id)
      .toSorted()
    yield* buildLoader(loaderDir, path.join(dist, "loader"), examples)
    const shared = yield* sharedExports(loaderDir)
    // An interrupted first build must never look like an unsigned legacy plugin directory.
    yield* fs.writeFileString(path.join(dist, "registry.sig"), "")
    for (const plugin of plugins) {
      yield* buildPlugin(plugin, path.join(dist, "plugins", plugin.id), shared)
    }
    // Isolated builds keep their pin with their fixtures and never replace the CLI's trust root.
    yield* writeRegistry(dist, outDir ?? path.join(root, "apps", "patcher", "dist"), plugins)
    yield* Effect.logInfo(
      `built loader, renderer host and ${plugins.length} plugin(s) into ${dist}`,
    )
    return plugins.map((plugin) => plugin.id)
  })
