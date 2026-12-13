import { expect, test } from "bun:test"

import { CONFIG_ENV, PROTOCOL_VERSION } from "@chatgpt-mod/protocol"
import { ConfigProvider, Effect, FileSystem, Layer, Path } from "effect"
import { Command } from "effect/cli"

import { cli } from "../src/distributions/windows/cli.ts"
import { install } from "../src/distributions/windows/copy/install.ts"
import { Layout } from "../src/layout.ts"
import { RegistryTrustDir } from "../src/registry/catalog.ts"
import { addPlugin } from "../src/registry/index.ts"
import { scenario } from "./support/world.ts"

const meta = { id: "demo", name: "Demo", version: "1.10.0", protocol: PROTOCOL_VERSION }
const source = 'throw new Error("the installer must never evaluate this")'
const digest = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex")

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { distPluginsDir, pluginsDir, roamingDataDir } = yield* Layout
  const dist = path.dirname(distPluginsDir)
  const input = path.join(distPluginsDir, "demo")
  const target = path.join(pluginsDir, "demo")
  const config = path.join(roamingDataDir, "custom.json")
  const manifest = JSON.stringify(meta)
  yield* fs.writeFileString(path.join(input, "plugin.json"), manifest)
  yield* fs.writeFileString(path.join(input, "renderer.js"), source)
  const key = yield* Effect.promise(() =>
    crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]),
  )
  const raw = yield* Effect.promise(() => crypto.subtle.exportKey("raw", key.publicKey))
  const trust = path.join(path.dirname(dist), "trust")
  yield* fs.makeDirectory(trust)
  yield* fs.writeFile(path.join(trust, "registry.pub"), new Uint8Array(raw))
  const provider = Layer.merge(
    Layer.succeed(RegistryTrustDir, trust),
    ConfigProvider.layer(ConfigProvider.fromUnknown({ [CONFIG_ENV]: config })),
  )
  const release = {
    id: meta.id,
    version: meta.version,
    bundled: false,
    protocol: meta.protocol,
    required: [],
    manifest: digest(manifest),
    renderer: digest(source),
  }
  const sign = (changes: object = {}) =>
    Effect.gen(function* () {
      const data = JSON.stringify({
        publisher: "chatgpt-mod/local",
        revoked: [],
        releases: [release],
        ...changes,
      })
      const signature = yield* Effect.promise(() =>
        crypto.subtle.sign("Ed25519", key.privateKey, new TextEncoder().encode(data)),
      )
      yield* fs.writeFileString(path.join(dist, "registry.json"), data)
      yield* fs.writeFile(path.join(dist, "registry.sig"), new Uint8Array(signature))
    })
  yield* sign()
  const add = (name = meta.id) => addPlugin(name).pipe(Effect.provide(provider))
  return {
    fs,
    path,
    input,
    target,
    pluginsDir,
    dist,
    config,
    manifest,
    provider,
    release,
    sign,
    add,
  }
})

test("install seeds signed defaults only and never overwrites an explicit add", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, input, target, pluginsDir, provider, release, sign, add } = yield* fixture
      const build = (id: string) =>
        Effect.gen(function* () {
          const dir = path.join(path.dirname(input), id)
          const manifest = JSON.stringify({ ...meta, id })
          yield* fs.makeDirectory(dir)
          yield* fs.writeFileString(path.join(dir, "plugin.json"), manifest)
          yield* fs.writeFileString(path.join(dir, "renderer.js"), source)
          return { ...release, id, bundled: true, manifest: digest(manifest) }
        })
      const included = yield* build("included")
      const withdrawn = yield* build("withdrawn")
      yield* build("stale")
      yield* sign({ releases: [release, included, withdrawn], revoked: ["withdrawn"] })
      const first = yield* install({ force: false }).pipe(Effect.provide(provider))
      expect(first.plugins).toEqual(["included"])
      expect(yield* fs.readDirectory(pluginsDir)).toEqual(["included"])
      expect((yield* add()).status).toBe("installed")
      yield* fs.writeFileString(path.join(target, "data.json"), "saved")
      yield* fs.writeFileString(path.join(input, "renderer.js"), "new version")
      yield* sign({
        releases: [included, { ...release, bundled: true, renderer: digest("new version") }],
      })
      const next = yield* install({ force: true }).pipe(Effect.provide(provider))
      expect(next.plugins).toEqual([])
      expect(yield* fs.readFileString(path.join(target, "renderer.js"))).toBe(source)
      expect(yield* fs.readFileString(path.join(target, "data.json"))).toBe("saved")
    }),
  )
})

test("install verifies the catalog and default bundle before changing the copy", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, dist, input, pluginsDir, provider, release, sign } = yield* fixture
      const run = Effect.flip(install({ force: false }).pipe(Effect.provide(provider)))
      yield* fs.writeFileString(path.join(dist, "registry.json"), "{}")
      expect((yield* run).message).toContain("signature")
      yield* sign({ releases: [{ ...release, bundled: true }] })
      yield* fs.writeFileString(path.join(input, "renderer.js"), "changed")
      expect((yield* run).message).toContain("digest")
      expect(yield* fs.exists(pluginsDir)).toBe(false)
      expect(yield* fs.exists((yield* Layout).root)).toBe(false)
    }),
  )
})

test("validates the exact public id before touching the filesystem", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const noFiles = FileSystem.layerNoop({
        lstat: () => Effect.die("unexpected filesystem access"),
        readFile: () => Effect.die("unexpected filesystem access"),
      })
      for (const id of [
        "",
        "Demo",
        "a_b",
        "demo ",
        "../demo",
        "a\\b",
        "c:/a",
        "https://a",
        "aux",
        "com1",
      ]) {
        const error = yield* Effect.flip(addPlugin(id).pipe(Effect.provide(noFiles)))
        expect(error.message).toBe("invalid plugin name")
      }
    }),
  )
})

test("the public CLI installs only the latest compatible signed bundle, without evaluating it", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, input, target, config, manifest, provider, release, sign, add } =
        yield* fixture
      yield* sign({
        releases: [
          { ...release, version: "1.9.9" },
          release,
          { ...release, version: "2.0.0", protocol: 99 },
          { ...release, version: "3.0.0", required: ["jobs.local"] },
        ],
      })
      yield* fs.writeFileString(path.join(input, "extra.js"), "unlisted")
      yield* Command.runWith(cli, { version: "test" })(["add", "demo"]).pipe(
        Effect.provide(provider),
      )
      expect((yield* fs.readDirectory(target)).toSorted()).toEqual(["plugin.json", "renderer.js"])
      expect(yield* fs.readFileString(path.join(target, "plugin.json"))).toBe(manifest)
      expect(yield* fs.readFileString(path.join(target, "renderer.js"))).toBe(source)
      expect(yield* fs.exists(config)).toBe(false)
      expect(yield* add()).toEqual({
        id: "demo",
        version: meta.version,
        status: "unchanged",
        enabled: true,
        required: [],
        effective: "next page load",
      })
    }),
  )
})

test("unknown, revoked, ambiguous and incompatible entries leave the profile absent", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, pluginsDir, release, sign, add } = yield* fixture
      expect((yield* Effect.flip(add("dem"))).message).toContain("unknown")
      yield* sign({ revoked: ["demo"] })
      expect((yield* Effect.flip(add())).message).toContain("revoked")
      yield* sign({ releases: [release, release] })
      expect((yield* Effect.flip(add())).message).toContain("duplicate")
      for (const change of [{ protocol: 99 }, { required: ["turn.route"] }]) {
        yield* sign({ releases: [{ ...release, ...change }] })
        expect((yield* Effect.flip(add())).message).toContain("no compatible")
      }
      expect(yield* fs.exists(pluginsDir)).toBe(false)
    }),
  )
})

test("neither a different publisher nor a replacement key in dist confers trust", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, dist, pluginsDir, sign, add } = yield* fixture
      yield* sign({ publisher: "other" })
      expect((yield* Effect.flip(add())).message).toContain("publisher")
      yield* sign()
      const other = yield* Effect.promise(() =>
        crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]),
      )
      const raw = yield* Effect.promise(() => crypto.subtle.exportKey("raw", other.publicKey))
      yield* fs.writeFile(path.join(dist, "registry.pub"), new Uint8Array(raw))
      const data = yield* fs.readFile(path.join(dist, "registry.json"))
      const signature = yield* Effect.promise(() =>
        crypto.subtle.sign("Ed25519", other.privateKey, new Uint8Array(data)),
      )
      yield* fs.writeFile(path.join(dist, "registry.sig"), new Uint8Array(signature))
      expect((yield* Effect.flip(add())).message).toContain("signature")
      yield* sign()
      yield* fs.writeFileString(path.join(dist, "registry.json"), "{}")
      expect((yield* Effect.flip(add())).message).toContain("signature")
      expect(yield* fs.exists(pluginsDir)).toBe(false)
    }),
  )
})

test("both hashes and the exact v1 manifest must match before publication", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, input, pluginsDir, release, sign, add } = yield* fixture
      const renderer = path.join(input, "renderer.js")
      const file = path.join(input, "plugin.json")
      yield* fs.writeFileString(renderer, "altered")
      expect((yield* Effect.flip(add())).message).toContain("digest")
      yield* fs.writeFileString(renderer, source)
      yield* fs.writeFileString(file, "{}")
      expect((yield* Effect.flip(add())).message).toContain("digest")
      for (const change of [
        { id: "other" },
        { version: "1.0.0" },
        { protocol: 99 },
        { capabilities: { required: ["jobs.local"] } },
      ]) {
        const text = JSON.stringify({ ...meta, ...change })
        yield* fs.writeFileString(file, text)
        yield* sign({ releases: [{ ...release, manifest: digest(text) }] })
        expect((yield* Effect.flip(add())).message).toContain("manifest")
      }
      expect(yield* fs.exists(pluginsDir)).toBe(false)
    }),
  )
})

test("preserves a refusal, settings and data on add, repeat and conflicting content", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, target, config, add } = yield* fixture
      const text = JSON.stringify({
        plugins: { demo: { enabled: false, settings: { theme: "dark" } } },
      })
      yield* fs.makeDirectory(path.dirname(config), { recursive: true })
      yield* fs.writeFileString(config, text)
      expect(yield* add()).toMatchObject({ enabled: false, status: "installed" })
      const data = path.join(target, "data.json")
      yield* fs.writeFileString(data, "kept")
      expect(yield* add()).toMatchObject({ enabled: false, status: "unchanged" })
      const renderer = path.join(target, "renderer.js")
      yield* fs.writeFileString(renderer, "active")
      expect((yield* Effect.flip(add())).message).toContain("already in use")
      expect(yield* fs.readFileString(config)).toBe(text)
      expect(yield* fs.readFileString(data)).toBe("kept")
      expect(yield* fs.readFileString(renderer)).toBe("active")
    }),
  )
})

test("invalid configuration never becomes implicit consent or appears in the error", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, config, pluginsDir, add } = yield* fixture
      yield* fs.makeDirectory(path.dirname(config), { recursive: true })
      yield* fs.writeFileString(config, "private")
      expect((yield* Effect.flip(add())).message).toBe(
        "invalid Mods configuration, refusing to assume activation",
      )
      expect(yield* fs.exists(pluginsDir)).toBe(false)
    }),
  )
})

test("a second directory declaring the same id blocks publication", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, pluginsDir, target, manifest, add } = yield* fixture
      const other = path.join(pluginsDir, "other")
      yield* fs.makeDirectory(other, { recursive: true })
      yield* fs.writeFileString(path.join(other, "plugin.json"), manifest)
      expect((yield* Effect.flip(add())).message).toContain("duplicate installed")
      expect(yield* fs.exists(target)).toBe(false)
    }),
  )
})

test("refuses a link in the source or the destination before following it", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, input, pluginsDir, target, add } = yield* fixture
      yield* fs.makeDirectory(pluginsDir, { recursive: true })
      for (const link of [input, path.join(input, "renderer.js"), pluginsDir]) {
        const linked = FileSystem.FileSystem.of({
          ...fs,
          lstat: (file) =>
            fs
              .lstat(file)
              .pipe(
                Effect.map((info) =>
                  file === link ? { ...info, type: "SymbolicLink" as const } : info,
                ),
              ),
        })
        const error = yield* Effect.flip(
          add().pipe(Effect.provideService(FileSystem.FileSystem, linked)),
        )
        expect(error.message).toContain("unsafe")
        expect(yield* fs.exists(target)).toBe(false)
      }
    }),
  )
})

test("a conflicting installation appearing during staging keeps its files", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, target, manifest, add } = yield* fixture
      const renderer = path.join(target, "renderer.js")
      const concurrent = FileSystem.FileSystem.of({
        ...fs,
        makeTempDirectoryScoped: (options) =>
          Effect.gen(function* () {
            const stage = yield* fs.makeTempDirectoryScoped(options)
            yield* fs.makeDirectory(target)
            yield* fs.writeFileString(path.join(target, "plugin.json"), manifest)
            yield* fs.writeFileString(renderer, "concurrent")
            return stage
          }),
      })
      const error = yield* Effect.flip(
        add().pipe(Effect.provideService(FileSystem.FileSystem, concurrent)),
      )
      expect(error.message).toContain("already in use")
      expect(yield* fs.readFileString(renderer)).toBe("concurrent")
    }),
  )
})

test("a failed final rename exposes no partial bundle and retry succeeds", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const { fs, path, pluginsDir, target, add } = yield* fixture
      const interrupted = FileSystem.FileSystem.of({
        ...fs,
        rename: (from, to) =>
          Effect.gen(function* () {
            expect(path.dirname(from)).toBe(path.dirname(pluginsDir))
            expect((yield* fs.readDirectory(from)).toSorted()).toEqual([
              "plugin.json",
              "renderer.js",
            ])
            expect(to).toBe(target)
            return yield* fs.rename(path.join(from, "missing"), to)
          }),
      })
      const failure = yield* Effect.flip(
        add().pipe(Effect.provideService(FileSystem.FileSystem, interrupted)),
      )
      expect(failure._tag).toBe("PlatformError")
      expect(yield* fs.readDirectory(pluginsDir)).toEqual([])
      expect(yield* fs.readDirectory(path.dirname(pluginsDir))).toEqual(["plugins"])
      expect((yield* add()).status).toBe("installed")
    }),
  )
})
