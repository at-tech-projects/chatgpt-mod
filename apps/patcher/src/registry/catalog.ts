import {
  PLUGIN_MANIFEST_FILE,
  PLUGIN_RENDERER_FILE,
  PluginId,
  PluginManifest,
  PROTOCOL_VERSION,
} from "@chatgpt-mod/protocol"
import { Context, Effect, FileSystem, Path, Schema } from "effect"

import { fileType } from "../filesystem/paths.ts"
import { sha256Hex } from "../hash.ts"
import { Layout } from "../layout.ts"
import { checkDirectory, readFile, refused } from "./files.ts"

const LocalId = PluginId.check(
  Schema.isMaxLength(255),
  Schema.isPattern(/^(?!(?:con|prn|aux|nul|com\d|lpt\d)$)/u),
)
const Digest = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u))
const Version = Schema.String.check(
  Schema.isPattern(/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/u),
)
const Registry = Schema.fromJsonString(
  Schema.Struct({
    publisher: Schema.Literal("chatgpt-mod/local"),
    revoked: Schema.Array(PluginId),
    releases: Schema.Array(
      Schema.Struct({
        id: LocalId,
        version: Version,
        bundled: Schema.Boolean,
        protocol: Schema.Int,
        required: Schema.Array(Schema.String),
        manifest: Digest,
        renderer: Digest,
      }),
    ),
  }),
)
type Release = (typeof Registry.Type)["releases"][number]

export interface BundleFiles {
  readonly id: string
  readonly manifest?: Uint8Array
  readonly renderer: Uint8Array
}

const decoder = new TextDecoder()
const strict = { onExcessProperty: "error" } as const

// An invocation from a project with its own .env cannot substitute the CLI's trust root.
export const RegistryTrustDir = Context.Reference<string>("@chatgpt-mod/patcher/RegistryTrustDir", {
  defaultValue: () => `${import.meta.dir}/../../dist`,
})

const trustedKey = Effect.gen(function* () {
  const path = yield* Path.Path
  const dir = path.normalize(yield* RegistryTrustDir)
  yield* checkDirectory(dir)
  return yield* readFile(path.join(dir, "registry.pub")).pipe(
    Effect.mapError(() => refused("missing local registry key: run `bun run build` first")),
  )
})

const verify = (pin: Uint8Array, data: Uint8Array, signature: Uint8Array) =>
  Effect.tryPromise({
    try: async () => {
      const key = await crypto.subtle.importKey("raw", new Uint8Array(pin), "Ed25519", false, [
        "verify",
      ])
      return crypto.subtle.verify("Ed25519", key, new Uint8Array(signature), new Uint8Array(data))
    },
    catch: () => refused("invalid registry key or signature"),
  })

const readRegistry = Effect.gen(function* () {
  const path = yield* Path.Path
  const dist = path.dirname((yield* Layout).distPluginsDir)
  yield* checkDirectory(dist)
  const index = path.join(dist, "registry.json")
  const sig = path.join(dist, "registry.sig")
  if ((yield* fileType(index)) === undefined && (yield* fileType(sig)) === undefined) {
    return
  }
  const data = yield* readFile(index)
  const signature = yield* readFile(sig)
  if (!(yield* verify(yield* trustedKey, data, signature))) {
    return yield* refused("invalid registry signature")
  }
  return yield* Schema.decodeEffect(
    Registry,
    strict,
  )(decoder.decode(data)).pipe(
    Effect.mapError(() => refused("invalid registry or untrusted publisher")),
  )
})

const latest = (registry: typeof Registry.Type, id: string) =>
  Effect.gen(function* () {
    const releases = registry.releases.filter((entry) => entry.id === id)
    if (releases.length === 0) return yield* refused(`unknown plugin: ${id}`)
    if (new Set(releases.map((entry) => entry.version)).size !== releases.length) {
      return yield* refused(`duplicate release: ${id}`)
    }
    // The local v1 loader qualifies no additional permissions.
    const [release] = releases
      .filter((entry) => entry.protocol === PROTOCOL_VERSION && entry.required.length === 0)
      .toSorted((a, b) => Bun.semver.order(b.version, a.version))
    return release
  })

const readBundle = (release: Release) =>
  Effect.gen(function* () {
    const { id } = release
    const path = yield* Path.Path
    const { distPluginsDir } = yield* Layout
    const dir = path.join(distPluginsDir, id)
    yield* checkDirectory(dir)
    const manifest = yield* readFile(path.join(dir, PLUGIN_MANIFEST_FILE))
    const renderer = yield* readFile(path.join(dir, PLUGIN_RENDERER_FILE))
    if (
      (yield* sha256Hex(manifest)) !== release.manifest ||
      (yield* sha256Hex(renderer)) !== release.renderer
    ) {
      return yield* refused(`content digest mismatch: ${id}`)
    }
    const plugin = yield* Schema.decodeEffect(
      Schema.fromJsonString(PluginManifest),
      strict,
    )(decoder.decode(manifest)).pipe(
      Effect.mapError(() => refused(`invalid plugin manifest: ${id}`)),
    )
    if (
      plugin.id !== id ||
      plugin.version !== release.version ||
      plugin.protocol !== release.protocol
    ) {
      return yield* refused(`plugin manifest mismatch: ${id}`)
    }
    return { id, version: plugin.version, required: release.required, manifest, renderer }
  })

export const resolveBundle = (id: string) =>
  Effect.gen(function* () {
    if (!Schema.is(LocalId)(id)) return yield* refused("invalid plugin name")
    const registry = yield* readRegistry
    if (!registry) return yield* refused("missing local registry: run `bun run build` first")
    if (registry.revoked.includes(id)) return yield* refused(`revoked plugin: ${id}`)
    const release = yield* latest(registry, id)
    if (!release) return yield* refused(`no compatible release: ${id}`)
    return yield* readBundle(release)
  })

// Old local builds predate the catalog and can contain renderer-only examples.
const legacyBundles = Effect.gen(function* () {
  const { distPluginsDir } = yield* Layout
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const bundles: Array<BundleFiles> = []
  yield* checkDirectory(distPluginsDir)
  if ((yield* fileType(distPluginsDir)) === undefined) return bundles
  for (const id of yield* fs.readDirectory(distPluginsDir)) {
    const dir = path.join(distPluginsDir, id)
    if (!Schema.is(LocalId)(id) || (yield* fileType(dir)) !== "Directory") continue
    const script = path.join(dir, PLUGIN_RENDERER_FILE)
    if ((yield* fileType(script)) !== "File") continue
    const renderer = yield* readFile(script)
    const file = path.join(dir, PLUGIN_MANIFEST_FILE)
    if ((yield* fileType(file)) === undefined) {
      bundles.push({ id, renderer })
      continue
    }
    const manifest = yield* readFile(file)
    const plugin = Schema.decodeOption(Schema.fromJsonString(PluginManifest))(
      decoder.decode(manifest),
    )
    if (
      plugin._tag === "Some" &&
      plugin.value.id === id &&
      plugin.value.protocol === PROTOCOL_VERSION
    ) {
      bundles.push({ id, renderer, manifest })
    }
  }
  return bundles
})

/** Verify all defaults before install starts changing the copy or the profile. */
export const bundledPlugins = Effect.gen(function* () {
  const registry = yield* readRegistry
  if (!registry) return yield* legacyBundles
  const bundles: Array<BundleFiles> = []
  for (const id of new Set(registry.releases.map((release) => release.id))) {
    if (registry.revoked.includes(id)) continue
    const release = yield* latest(registry, id)
    if (release?.bundled === true) bundles.push(yield* readBundle(release))
  }
  return bundles
})
