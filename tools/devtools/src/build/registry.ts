import { PLUGIN_MANIFEST_FILE, PLUGIN_RENDERER_FILE, PROTOCOL_VERSION } from "@chatgpt-mod/protocol"
import { Crypto, Effect, FileSystem, Path } from "effect"

import { BuildError } from "./bundle.ts"
import type { PluginWorkspace } from "./workspaces.ts"

const release = (dist: string, plugin: PluginWorkspace) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const crypto = yield* Crypto.Crypto
    const group = path.basename(path.dirname(plugin.dir))
    const digest = (file: string) =>
      fs.readFile(path.join(dist, "plugins", plugin.id, file)).pipe(
        Effect.flatMap((bytes) => crypto.digest("SHA-256", bytes)),
        Effect.map((bytes) => bytes.toHex()),
      )
    return {
      id: plugin.id,
      version: plugin.version,
      bundled: group === "examples" || group === "apps",
      protocol: PROTOCOL_VERSION,
      required: [],
      manifest: yield* digest(PLUGIN_MANIFEST_FILE),
      renderer: yield* digest(PLUGIN_RENDERER_FILE),
    }
  })

// A fresh key binds the CLI to this local build. The private key never leaves Web Crypto.
const sign = (data: Uint8Array<ArrayBuffer>) =>
  Effect.tryPromise({
    try: async () => {
      const key = await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"])
      const signature = await crypto.subtle.sign("Ed25519", key.privateKey, data)
      const publicKey = await crypto.subtle.exportKey("raw", key.publicKey)
      return { signature: new Uint8Array(signature), pin: new Uint8Array(publicKey) }
    },
    catch: () => new BuildError({ target: "registry", message: "cannot sign the local registry" }),
  })

/** Index only this build's workspaces, never stale or unrelated directories under dist/plugins. */
export const writeRegistry = (
  dist: string,
  trustDir: string,
  plugins: ReadonlyArray<PluginWorkspace>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const releases = yield* Effect.forEach(plugins, (plugin) => release(dist, plugin))
    const registry = { publisher: "chatgpt-mod/local", revoked: [], releases }
    const data = new TextEncoder().encode(`${JSON.stringify(registry, null, 2)}\n`)
    const { signature, pin } = yield* sign(data)
    yield* fs.writeFile(path.join(dist, "registry.json"), data)
    yield* fs.writeFile(path.join(dist, "registry.sig"), signature)
    yield* fs.makeDirectory(trustDir, { recursive: true })
    yield* fs.writeFile(path.join(trustDir, "registry.pub"), pin)
  })
