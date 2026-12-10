import { expect, test } from "bun:test"

import { ModConfig, PluginManifest } from "@chatgpt-mod/protocol"
import { Schema } from "effect"

test("a missing plugins section decodes to an empty configuration", () => {
  expect(Schema.decodeSync(ModConfig)({})).toEqual({ plugins: {} })
})

test("plugins are enabled unless the user disables them", () => {
  const config = Schema.decodeSync(ModConfig)({
    plugins: { a: {}, b: { enabled: false, config: { x: 1 } } },
  })
  expect(config.plugins["a"]?.enabled).toBe(true)
  expect(config.plugins["b"]).toEqual({ enabled: false, config: { x: 1 } })
})

test("plugin ids are lowercase kebab-case", () => {
  const decode = Schema.decodeUnknownExit(PluginManifest)
  const manifest = { name: "X", version: "1.0.0", protocol: 1 }
  expect(decode({ ...manifest, id: "project-filter" })._tag).toBe("Success")
  expect(decode({ ...manifest, id: "Project Filter" })._tag).toBe("Failure")
})
