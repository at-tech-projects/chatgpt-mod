import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Path, Schema, Stream } from "effect"
import { ChildProcess } from "effect/process"

const violations = {
  "packages/runtime/src/main.ts": 'export * from "@chatgpt-mod/plugin-other"',
  "apps/docs/src/view.ts": 'import type { View } from "../../../plugins/other/src/index.ts"',
  "plugins/first/src/tab.ts": 'export { tab } from "../../other/src/tab.ts"',
  "plugins/first/src/other.ts": 'import { plugin } from "another-plugin"',
  "plugins/first/test/fixture.ts": 'export * from "@chatgpt-mod/plugin-other"',
  "plugins/examples/one/test/demo.ts": 'void import(".././../two/src/index.ts")',
  "plugins/examples/two/src/model.ts": 'void import("@chatgpt-mod/shared")',
  "plugins/other/src/load.ts": "void import(name)",
}
const allowed = {
  "plugins/first/test/local.ts": 'export * from "../src/index.ts"',
  "plugins/first/src/deep/view/item.ts": 'export * from "../../index.ts"',
  "plugins/examples/one/src/view.ts": 'import { Button } from "@chatgpt-mod/ui"',
  "packages/loader/src/main/example.ts": 'export * from "@chatgpt-mod/shared"',
  "apps/patcher/src/example.ts": 'export * from "@chatgpt-mod/shared"',
}

// Keep the real workspace rules. The fixture has no tsconfig or Effect type-aware preset.
const workspaceRules = Schema.fromJsonString(
  Schema.Struct({
    plugins: Schema.Array(Schema.String),
    jsPlugins: Schema.Array(Schema.String),
    overrides: Schema.Array(Schema.Json),
  }),
)
const report = Schema.fromJsonString(
  Schema.Struct({
    diagnostics: Schema.Array(Schema.Struct({ filename: Schema.String, code: Schema.String })),
  }),
)

test("Oxlint isolates plugins and examples, including tests and dynamic imports", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = path.resolve(import.meta.dir, "../../..")
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "plugin-isolation-" })
      const config = yield* fs.readFileString(path.join(root, ".oxlintrc.json"))
      const rules = yield* Schema.decodeEffect(workspaceRules)(config)
      yield* fs.writeFileString(path.join(cwd, ".oxlintrc.json"), JSON.stringify(rules))
      yield* fs.copyFile(
        path.join(root, "isolation.config.ts"),
        path.join(cwd, "isolation.config.ts"),
      )
      for (const [file, text] of Object.entries({ ...violations, ...allowed })) {
        const target = path.join(cwd, file)
        yield* fs.makeDirectory(path.dirname(target), { recursive: true })
        yield* fs.writeFileString(target, text)
      }
      const cli = path.join(root, "node_modules/oxlint/bin/oxlint")
      const lint = yield* ChildProcess.make("node", [cli, "--threads=1", "--format=json", "."], {
        cwd,
        stderr: "inherit",
      })
      const json = yield* lint.stdout.pipe(Stream.decodeText, Stream.mkString)
      expect(json).toContain("diagnostics")
      const { diagnostics } = yield* Schema.decodeEffect(report)(json)
      expect(Number(yield* lint.exitCode)).toBe(1)
      const rejected = new Set(
        diagnostics
          .filter(
            ({ code }) =>
              code === "workspace(isolation)" || code === "eslint(no-restricted-imports)",
          )
          .map(({ filename }) => filename.replaceAll("\\", "/")),
      )
      expect(rejected).toEqual(new Set(Object.keys(violations)))
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  ))
