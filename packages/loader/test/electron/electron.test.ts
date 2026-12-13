import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { cp, mkdir, mkdtempDisposable, readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import {
  CONFIG_ENV,
  EXAMPLES_ENV,
  OFFICIAL_APP_ENV,
  PLUGIN_MANIFEST_FILE,
  PLUGINS_ENV,
  PluginId,
  PluginManifest,
} from "@chatgpt-mod/protocol"
import { Schema } from "effect"

const version = "26.1209.22210"
const live = Bun.env["npm_lifecycle_event"] === "test:electron"

const readRegistry = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      releases: Schema.Array(Schema.Struct({ id: PluginId, manifest: Schema.String })),
    }),
  ),
)
const readManifest = Schema.decodeUnknownSync(Schema.fromJsonString(PluginManifest))
const readWorkspace = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ chatgptMod: Schema.optionalKey(Schema.Struct({ id: PluginId })) }),
  ),
)

for (const examples of [false, true])
  test.skipIf(!live)(
    `the built loader and preload start in isolated Electron with examples=${String(examples)}`,
    async () => {
      const electron: unknown = createRequire(import.meta.url)("electron")
      if (typeof electron !== "string") throw new Error("Install the Electron development binary")
      await using temp = await mkdtempDisposable(join(tmpdir(), "chatgpt-mod-electron-"))
      const root = temp.path
      const repo = resolve(import.meta.dir, "../../../..")
      const { releases } = readRegistry(await readFile(join(repo, "dist/registry.json"), "utf8"))
      const ids = new Set(releases.map(({ id }) => id))
      expect(ids.size).toBe(releases.length)
      const official = new Set<string>()
      for await (const path of new Bun.Glob("plugins/*/package.json").scan({ cwd: repo })) {
        const { chatgptMod } = readWorkspace(await readFile(join(repo, path), "utf8"))
        if (chatgptMod !== undefined) official.add(chatgptMod.id)
      }
      expect(official.size).toBeGreaterThan(0)
      expect(ids.size).toBeGreaterThan(official.size)
      for (const id of official) expect(ids.has(id)).toBe(true)

      const plugins = join(root, "plugins")
      await mkdir(plugins)
      await Promise.all(
        releases.map(async ({ id, manifest }) => {
          const source = join(repo, "dist/plugins", id)
          const text = await readFile(join(source, PLUGIN_MANIFEST_FILE), "utf8")
          expect(readManifest(text).id).toBe(id)
          expect(createHash("sha256").update(text).digest("hex")).toBe(manifest)
          await cp(source, join(plugins, id), { recursive: true })
        }),
      )
      const expected = ["codex-adapter", ...(examples ? ids : official)].toSorted()
      await cp(join(repo, "dist/loader"), root, { recursive: true })
      const html = join(
        repo,
        "packages/codex-adapter/test/fixtures",
        version.split(".", 2).join("-"),
        "codex.html",
      )
      await Bun.write(join(root, "index.html"), Bun.file(html))
      await Bun.write(join(root, "count"), String(expected.length))
      await Bun.write(
        join(root, "package.json"),
        JSON.stringify({ name: "mod-test", version, main: "main.cjs" }),
      )
      const build = await Bun.build({
        entrypoints: [fileURLToPath(new URL("./app.ts", import.meta.url))],
        target: "node",
        format: "cjs",
        external: ["electron"],
        outdir: root,
        naming: "main.cjs",
      })
      if (!build.success) throw new AggregateError(build.logs)
      const home = join(root, "codex")
      await mkdir(home)
      const child = Bun.spawn([electron, `--user-data-dir=${join(root, "chromium")}`, root], {
        env: {
          ...Bun.env,
          HOME: root,
          APPDATA: root,
          USERPROFILE: root,
          CODEX_HOME: home,
          [OFFICIAL_APP_ENV]: "",
          [PLUGINS_ENV]: plugins,
          [EXAMPLES_ENV]: examples ? "1" : "0",
          [CONFIG_ENV]: join(root, "config.json"),
        },
        timeout: 15000,
        stdout: "inherit",
        stderr: "inherit",
      })
      const code = await child.exited
      if (code !== 0)
        throw new Error(
          await readFile(join(root, "error.txt"), "utf8").catch(() => `Electron exit ${code}`),
        )
      const result: unknown = await Bun.file(join(root, "result.json")).json()
      expect(result).toEqual({
        bridge: true,
        profile: version,
        active: expected,
        total: expected.length,
      })
    },
    30000,
  )
