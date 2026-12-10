import type { BunPlugin } from "bun"

/**
 * Effect 4.0.6 reads `import.meta?.env` in ConfigProvider.fromEnv. That is a syntax error in
 * IIFE and CommonJS bundles, and Bun's `define` does not match the optional chain, so this
 * plugin rewrites that one expression. Reassess when upgrading Effect.
 */
export const effectImportMetaPlugin: BunPlugin = {
  name: "effect-import-meta",
  setup: (build) => {
    build.onLoad({ filter: /[\\/]effect[\\/]dist[\\/]ConfigProvider\.js$/u }, async (args) => ({
      contents: (await Bun.file(args.path).text()).replaceAll("import.meta?.env", "undefined"),
      loader: "js",
    }))
  },
}
