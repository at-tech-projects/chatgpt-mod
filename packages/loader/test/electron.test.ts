import { expect, test } from "bun:test"
import { cp, mkdir, mkdtempDisposable, readdir, readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { CONFIG_ENV, EXAMPLES_ENV, PLUGINS_ENV } from "@chatgpt-mod/protocol"

const version = "26.1209.22210"
const live = Bun.env["npm_lifecycle_event"] === "test:electron"

for (const examples of [false, true])
  test.skipIf(!live)(
    `the built loader and preload start in isolated Electron with examples=${String(examples)}`,
    async () => {
      const electron: unknown = createRequire(import.meta.url)("electron")
      if (typeof electron !== "string") throw new Error("Install the Electron development binary")
      await using temp = await mkdtempDisposable(join(tmpdir(), "chatgpt-mod-electron-"))
      const root = temp.path
      const repo = resolve(import.meta.dir, "../../..")
      const plugins = join(repo, "dist/plugins")
      const ids = await readdir(plugins)
      expect(ids).toContain("orchestrator")
      const expected = examples
        ? ["codex-adapter", ...ids].toSorted()
        : ["codex-adapter", "orchestrator"]
      await cp(join(repo, "dist/loader"), root, { recursive: true })
      const html = join(repo, "packages/codex-adapter/test/fixtures", `codex-${version}.html`)
      await Bun.write(join(root, "index.html"), Bun.file(html))
      await Bun.write(join(root, "count"), String(expected.length))
      await Bun.write(
        join(root, "package.json"),
        JSON.stringify({ name: "mod-test", version, main: "main.cjs" }),
      )
      const build = await Bun.build({
        entrypoints: [fileURLToPath(new URL("./electron-app.ts", import.meta.url))],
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
          USERPROFILE: root,
          CODEX_HOME: home,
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
