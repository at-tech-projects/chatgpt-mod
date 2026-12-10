import { HOST_GLOBAL, SHARED_MODULES } from "@chatgpt-mod/protocol"
import type { BunPlugin } from "bun"
import { Effect } from "effect"

import { BuildError } from "./bundle.ts"

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/u
const NAMESPACE = "chatgpt-mod-shared"

/** Export names of each shared module, read from the copies the renderer host bundles. */
export const sharedExports = (hostPackageDir: string) =>
  Effect.forEach(SHARED_MODULES, (specifier) =>
    Effect.tryPromise({
      try: async () => {
        const module: unknown = await import(Bun.resolveSync(specifier, hostPackageDir))
        const names = typeof module === "object" && module !== null ? Object.keys(module) : []
        return [specifier, names] as const
      },
      catch: (cause) => new BuildError({ target: specifier, message: String(cause) }),
    }),
  ).pipe(Effect.map((entries) => new Map(entries)))

const shim = (specifier: string, names: ReadonlyArray<string>) =>
  [
    `const m = globalThis[${JSON.stringify(HOST_GLOBAL)}].modules[${JSON.stringify(specifier)}];`,
    ...names
      .filter((name) => name !== "default" && IDENTIFIER.test(name))
      .map((name) => `export const ${name} = m.${name};`),
    names.includes("default") ? "export default m.default;" : "",
  ].join("\n")

/** Replaces imports of shared modules by lookups on the renderer host (one copy per page). */
export const sharedModulesPlugin = (
  exports: ReadonlyMap<string, ReadonlyArray<string>>,
): BunPlugin => ({
  name: "chatgpt-mod-shared-modules",
  setup: (build) => {
    const filter = new RegExp(
      `^(${[...exports.keys()].map((key) => RegExp.escape(key)).join("|")})$`,
      "u",
    )
    build.onResolve({ filter }, (args) => ({ path: args.path, namespace: NAMESPACE }))
    build.onLoad({ filter: /.*/u, namespace: NAMESPACE }, (args) => ({
      contents: shim(args.path, exports.get(args.path) ?? []),
      loader: "js",
    }))
  },
})

/** Virtual entry registering a plugin module's `plugin` export with the renderer host. */
export const pluginEntryPlugin = (
  id: string,
  entryFile: string,
  resolveDir: string,
): BunPlugin => ({
  name: "chatgpt-mod-plugin-entry",
  setup: (build) => {
    build.onResolve({ filter: new RegExp(`^plugin-entry:${id}$`, "u") }, () => ({
      path: id,
      namespace: "chatgpt-mod-entry",
    }))
    build.onLoad({ filter: /.*/u, namespace: "chatgpt-mod-entry" }, () => ({
      contents: [
        `import { plugin } from ${JSON.stringify(entryFile)};`,
        `globalThis[${JSON.stringify(HOST_GLOBAL)}].register(plugin);`,
      ].join("\n"),
      loader: "ts",
      resolveDir,
    }))
  },
})
