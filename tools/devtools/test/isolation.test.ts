import { expect, test } from "bun:test"

import { HOST_GLOBAL, SHARED_MODULES } from "@chatgpt-mod/protocol"
import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, type Layer, Path, Schema, Stream } from "effect"
import { ChildProcess } from "effect/process"

import { bundle } from "../src/build/bundle.ts"
import {
  pluginEntryPlugin,
  sharedExports,
  sharedModulesPlugin,
} from "../src/build/shared-modules.ts"
import { pluginWorkspaces } from "../src/plugins/discovery.ts"

const violations = {
  "tools/review/src/sdk.ts": 'import { fakeStorage } from "@chatgpt-mod/sdk/testing"',
  "tools/review/src/dynamic.ts": 'void import("@chatgpt-mod/sdk/testing")',
  "tools/review/src/require.ts": 'void require("@chatgpt-mod/sdk")',
  "tools/review/src/resolve.ts": 'void import.meta.resolve("@chatgpt-mod/sdk")',
  "tools/review/test/type.ts": 'import type { Ref } from "@chatgpt-mod/sdk/testing"',
  "tools/review/test/inline.ts": 'export type Ref = typeof import("@chatgpt-mod/sdk/testing")',
  "tools/review/test/alias.ts": 'import sdk = require("npm:@chatgpt-mod/sdk"); void sdk',
  "tools/review/src/cross.ts": 'export * from "../../playwright/src/index.ts"',
  "tools/review/test/cross.ts": 'void import(".././../playwright/src/index.ts")',
  "packages/runtime/src/main.ts": 'export * from "@chatgpt-mod/plugin-other"',
  "packages/runtime/src/shared.ts": 'void import("@chatgpt-mod/shared")',
  "packages/sdk/src/testing/ref.ts": 'void import("@chatgpt-mod/plugin-other")',
  "packages/sdk/src/private.ts": 'export * from "@chatgpt-mod/shared/src/new-chat.ts"',
  "packages/codex-adapter/src/private.ts": 'void import("@chatgpt-mod/shared/src/new-chat.ts")',
  "packages/shared/src/depends-on-sdk.ts": 'export * from "@chatgpt-mod/sdk"',
  "packages/sdk/test/inline.ts": 'export type Ref = typeof import("@chatgpt-mod/plugin-other")',
  "packages/sdk/test/shared-inline.ts": 'export type Ref = typeof import("@chatgpt-mod/shared")',
  "packages/sdk/test/cross.ts": 'void import("../../../plugins/other/src/index.ts")',
  "packages/sdk/test/require-plugin.ts": 'void require("../../../plugins/other/src/index.ts")',
  "packages/sdk/test/require-dynamic.ts": "void require(name)",
  "packages/sdk/test/resolve-plugin.ts": 'void import.meta.resolve("@chatgpt-mod/plugin-other")',
  "packages/sdk/test/adapter.ts": 'void import("@chatgpt-mod/codex-adapter")',
  "apps/docs/src/view.ts": 'import type { View } from "../../../plugins/other/src/index.ts"',
  "apps/docs/src/require-plugin.ts": 'void require("npm:@chatgpt-mod/plugin-x")',
  "apps/docs/src/resolve-plugin.ts": 'void import.meta.resolve("../../../plugins/other/src")',
  "apps/preview/test/shared.ts": 'void import("@chatgpt-mod/shared")',
  "apps/preview/src/resolve-shared.ts": 'void import.meta.resolve("@chatgpt-mod/shared")',
  "plugins/first/src/tab.ts": 'export { tab } from "../../other/src/tab.ts"',
  "plugins/first/src/windows-path.ts": `void import(${JSON.stringify("..\\..\\other\\src\\tab.ts")})`,
  "plugins/first/src/other.ts": 'import { plugin } from "another-plugin"',
  "plugins/first/src/shared.ts": 'import type { Ref } from "@chatgpt-mod/shared"',
  "plugins/first/test/fixture.ts": 'export * from "@chatgpt-mod/plugin-other"',
  "plugins/first/test/require-plugin.ts": 'void require("../../other/src/index.ts")',
  "plugins/first/test/require-dynamic.ts": "void require(name)",
  "plugins/first/test/resolve-plugin.ts": 'void import.meta["resolve"]("../../other/src")',
  "plugins/first/test/resolve-npm.ts": 'void import.meta.resolve("npm:@chatgpt-mod/plugin-x")',
  "plugins/first/test/shared.ts": 'export * from "@chatgpt-mod/shared"',
  "plugins/first/test/shared-alias.ts": 'import ref = require("@chatgpt-mod/shared"); void ref',
  "plugins/first/test/node-modules.ts": 'void import("../node_modules/another-plugin/entry.ts")',
  "plugins/examples/one/test/demo.ts": 'void import(".././../two/src/index.ts")',
  "plugins/examples/two/src/model.ts": 'void import("@chatgpt-mod/shared")',
  "plugins/examples/two/test/inline.ts": 'export type Ref = typeof import("../../one/src/tab.ts")',
  "plugins/examples/two/test/shared.ts": 'void import("@chatgpt-mod/shared")',
  "plugins/other/src/load.ts": "void import(name)",
}
const allowed = {
  "tools/review/src/report.ts": 'import type { TestResult } from "@playwright/test/reporter"',
  "tools/review/test/local.ts": 'void import("../src/model.ts")',
  "tools/review/src/deep/view/item.ts": 'export * from "../../../src/model.ts"',
  "plugins/first/test/local.ts": 'export * from "../src/index.ts"',
  "plugins/first/test/require-local.ts": 'void require("../src/index.ts")',
  "plugins/first/test/resolve-local.ts": 'void import.meta.resolve("../src/index.ts")',
  "plugins/first/test/resolve-testing.ts": 'void import.meta.resolve("@chatgpt-mod/sdk/testing")',
  "plugins/first/test/testing.ts": 'void import("@chatgpt-mod/sdk/testing")',
  "plugins/first/src/deep/view/item.ts": 'export * from "../../index.ts"',
  "plugins/examples/one/test/local.ts": 'export type Ref = typeof import("../src/index.ts")',
  "plugins/examples/one/src/view.ts": 'import { Button } from "@chatgpt-mod/ui"',
  "apps/docs/src/deep/view/page.ts": 'export * from "../../index.ts"',
  "apps/docs/src/require-shadowed.ts": "function load(require, name) { return require(name) }",
  "apps/docs/src/resource.ts":
    'void new URL("../../../plugins/other/docs/index.md", import.meta.url)',
  "apps/preview/src/resolve-sdk.ts": 'void import.meta.resolve("@chatgpt-mod/sdk")',
  "packages/runtime/src/plugin.ts": "export type Plugin = { id: string }",
  "packages/sdk/src/testing/shared.ts": 'export * from "@chatgpt-mod/shared"',
  "packages/codex-adapter/src/shared.ts": 'void import("@chatgpt-mod/shared")',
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
const repository = Path.Path.pipe(Effect.map((path) => path.resolve(import.meta.dir, "../../..")))
const runTest = <A, E>(effect: Effect.Effect<A, E, Layer.Success<typeof BunServices.layer>>) =>
  Effect.runPromise(effect.pipe(Effect.provide(BunServices.layer)))

test("Oxlint isolates plugins and examples across module loading forms", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* repository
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

const dependencySection = Schema.optionalKey(Schema.Record(Schema.String, Schema.String))
const packageManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    dependencies: dependencySection,
    devDependencies: dependencySection,
    optionalDependencies: dependencySection,
    peerDependencies: dependencySection,
  }),
)

test("SDK sources, doubles and tests stay independent of discovered plugins", () =>
  runTest(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* repository
      const manifests = yield* pluginManifests(root)
      const names = manifests.flatMap(({ id, name, pkg }) => [id, name, pkg.name])
      expect(names.length).toBeGreaterThan(0)
      const identifiers = names.map((name) => RegExp.escape(name)).join("|")
      const concretePlugin = new RegExp(
        `(?<![\\p{L}\\p{N}])(?:${identifiers})(?![\\p{L}\\p{N}])`,
        "iu",
      )
      const sdk = path.join(root, "packages", "sdk")
      const sources = new Bun.Glob("{src,test}/**/*.{ts,tsx,js,jsx,json,md,txt}")
      const files = ["package.json", ...(yield* listFiles(sources, sdk))]
      const references = yield* Effect.forEach(files, (file) =>
        fs.readFileString(path.join(sdk, file)).pipe(
          Effect.map((content) => {
            const text = `${file}\n${content}`
            const match =
              concretePlugin.exec(text) ??
              concretePlugin.exec(text.replaceAll(/([a-z])([A-Z])/gu, "$1 $2"))
            return match === null ? [] : [{ file, reference: match[0] }]
          }),
        ),
      )
      expect(references.flat()).toEqual([])
    }),
  ))

const listFiles = (glob: Bun.Glob, cwd: string) =>
  Effect.tryPromise(() => Array.fromAsync(glob.scan({ cwd })))

const pluginManifests = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    return yield* Effect.forEach(yield* pluginWorkspaces(root), (plugin) =>
      fs.readFileString(path.join(plugin.dir, "package.json")).pipe(
        Effect.flatMap(Schema.decodeEffect(packageManifest)),
        Effect.map((pkg) => ({ ...plugin, pkg })),
      ),
    )
  })

const sharedPackage = "@chatgpt-mod/shared"

test("plugin manifests stay on the host's public dependencies", () =>
  runTest(
    Effect.gen(function* () {
      const manifests = yield* pluginManifests(yield* repository)
      const privatePackages = new Set([sharedPackage, ...manifests.map(({ pkg }) => pkg.name)])
      const hostPackages = new Set<string>(SHARED_MODULES)
      const forbidden = manifests.flatMap(({ id, pkg }) => {
        const runtime = [pkg.dependencies, pkg.optionalDependencies, pkg.peerDependencies]
        const publicOnly = runtime.flatMap((entries) =>
          Object.keys(entries ?? {}).filter((name) => !hostPackages.has(name)),
        )
        const privateLinks = [...runtime, pkg.devDependencies].flatMap((entries) =>
          Object.entries(entries ?? {}).filter(([name, version]) => {
            const alias = /^(?:npm|workspace):(@?[^@]+)(?:@|$)/u.exec(version)?.[1]
            return privatePackages.has(name) || (alias !== undefined && privatePackages.has(alias))
          }),
        )
        return [...publicOnly, ...privateLinks].map((dependency) => ({ id, dependency }))
      })
      expect(forbidden).toEqual([])
    }),
  ))

test("plugin bundles resolve the public modules from the host", () =>
  runTest(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* repository
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "plugin-bundle-isolation-" })
      const entry = path.join(cwd, "index.tsx")
      const output = "renderer.js"
      yield* fs.writeFileString(
        entry,
        `import { definePlugin } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import React from "react"
export const plugin = { definePlugin, Effect, React, view: <Button /> }`,
      )
      const modules = yield* sharedExports(path.join(root, "packages", "loader"))
      yield* bundle("isolation fixture", {
        target: "browser",
        format: "iife",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        entrypoints: ["plugin-entry:isolation-fixture"],
        outdir: cwd,
        naming: output,
        plugins: [sharedModulesPlugin(modules), pluginEntryPlugin("isolation-fixture", entry, cwd)],
      })
      const renderer = yield* fs.readFileString(path.join(cwd, output))
      for (const module of SHARED_MODULES) {
        expect(renderer).toContain(
          `globalThis[${JSON.stringify(HOST_GLOBAL)}].modules["${module}"]`,
        )
      }
      expect([...modules.keys()]).toEqual([...SHARED_MODULES])
      expect(renderer).not.toContain(sharedPackage)
    }).pipe(Effect.scoped),
  ))
