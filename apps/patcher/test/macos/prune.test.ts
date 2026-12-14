import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem } from "effect"

import { macInventory, removeInventory } from "../../src/distributions/macos/files.ts"
import { bundleName } from "../../src/distributions/macos/layout.ts"
import {
  olderBundles,
  pruneSummary,
  retiredBundleReport,
} from "../../src/distributions/macos/prune.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"

test("only other full delivery hashes can be retired", () => {
  const root = "/tmp/example"
  const keep = "app-" + "0".repeat(64)
  const old = "app-" + "a".repeat(64)
  const names = [
    old,
    keep,
    "app-1",
    old + ".partial",
    ".prepare-A",
    "../" + old,
    "home",
    "profile",
    "plugins",
    "loader",
  ]
  expect(olderBundles(root, names, root + "/" + keep + "/" + bundleName)).toEqual([
    { kind: "bundle", path: root + "/" + old },
  ])
})

test.skipIf(!isMacOS)(
  "the deletion plan never follows links or deletes files added after preview",
  async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const base = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "mac-prune-test-" }),
        )
        const dir = base + "/old"
        yield* fs.makeDirectory(dir + "/app/contents", { recursive: true })
        yield* fs.writeFileString(base + "/outside", "keep")
        yield* fs.symlink(base, dir + "/app/link")
        yield* fs.writeFileString(dir + "/app/contents/code", "old")
        const inventory = yield* macInventory(dir)
        expect(yield* fs.exists(dir + "/app/contents/code")).toBe(true)
        yield* fs.writeFileString(dir + "/new", "unexpected")
        expect(yield* removeInventory(inventory).pipe(Effect.isFailure)).toBe(true)
        expect(yield* fs.readFileString(dir + "/new")).toBe("unexpected")
        expect(yield* fs.readFileString(base + "/outside")).toBe("keep")
        yield* removeInventory(yield* macInventory(dir))
        expect(yield* fs.exists(dir)).toBe(false)
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
    )
  },
)

test.skipIf(!isMacOS)("read-only folders extracted by a runtime are still removed", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const base = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "mac-prune-test-" }),
      )
      const dir = base + "/automation"
      const docs = dir + "/home/runtime/docs"
      yield* fs.makeDirectory(docs, { recursive: true })
      yield* fs.writeFileString(docs + "/guide.md", "read only")
      yield* fs.chmod(docs + "/guide.md", 0o400)
      yield* fs.chmod(docs, 0o500)
      yield* fs.chmod(dir + "/home/runtime", 0o500)
      yield* removeInventory(yield* macInventory(dir))
      expect(yield* fs.exists(dir)).toBe(false)
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
})

test("prune --yes keeps retired bundles and reports kept and removed bytes apart", () => {
  const bundle = { kind: "bundle", path: "/r/old", bytes: 100, removed: false }
  const failed = { kind: "bundle", path: "/r/busy", bytes: 0, removed: false, keptBecause: "busy" }
  const profile = { kind: "automation", path: "/r/automation-x", bytes: 30, removed: true }
  const preview = retiredBundleReport([bundle, failed], false)
  expect(preview[0]).toEqual(bundle)
  const applied = retiredBundleReport([bundle, failed], true)
  expect(applied.every((item) => !item.removed)).toBe(true)
  expect(applied[0]?.keptBecause).toBe("removed only after a verified start by launch")
  expect(applied[1]?.keptBecause).toBe("busy")
  const summary = pruneSummary(true, "/r/keep", [...applied, profile])
  expect(summary).toMatchObject({ applied: true, bytes: 130, removedBytes: 30, keptBytes: 100 })
  expect(Object.keys(summary).toSorted()).toEqual(
    ["applied", "bytes", "candidates", "keep", "keptBytes", "removedBytes"].toSorted(),
  )
})
