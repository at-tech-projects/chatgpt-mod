import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Schedule } from "effect"

import { macInventory, removeInventory } from "../../src/distributions/macos/files.ts"
import { bundleName } from "../../src/distributions/macos/layout.ts"
import {
  idle,
  olderBundles,
  pruneLaunchLogs,
  pruneSummary,
  retiredBundleReport,
} from "../../src/distributions/macos/prune.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"
import { exists, failure, macScenario } from "./fake-mac.ts"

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

test.skipIf(!isMacOS)("a folder is idle only once no process holds a file in it", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const base = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "mac-prune-test-" }),
      )
      const file = base + "/home/held.log"
      yield* fs.makeDirectory(base + "/home")
      yield* fs.writeFileString(file, "")
      const holder = yield* Effect.acquireRelease(
        Effect.sync(() => Bun.spawn(["/usr/bin/tail", "-f", file], { stdout: "ignore" })),
        (child) => Effect.promise(() => (child.kill(), child.exited)),
      )
      // lsof exits with 1 here although it lists tail, once tail has opened the file.
      const busy = yield* failure(idle(base)).pipe(
        Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 40 }),
      )
      expect(busy).toBe("A process has a file open in the folder")
      holder.kill()
      yield* Effect.promise(() => holder.exited)
      yield* idle(base)
      // lsof only warns on stderr about a path it cannot stat.
      expect(yield* failure(idle(base + "/missing"))).toBe("Cannot confirm that the folder is idle")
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

/** A launch id made of one repeated hex digit, shaped like crypto.randomUUID(). */
const id = (digit: string) => [8, 4, 4, 4, 12].map((length) => digit.repeat(length)).join("-")

test.skipIf(!isMacOS)(
  "prune lists old launch logs and removes them with --yes, except the latest and recent ones",
  async () => {
    await macScenario((world) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const now = Date.now()
        const log = (name: string, minutes: number) =>
          Effect.gen(function* () {
            const path = world.root + "/" + name
            yield* fs.writeFileString(path, "log line\n")
            const date = new Date(now - minutes * 60 * 1000)
            yield* fs.utimes(path, date, date)
            return path
          })
        // A persistent launch two hours ago, a disposable one an hour ago.
        const old = [
          yield* log("launch-" + id("a") + ".log", 120),
          yield* log("loader-" + id("a") + ".log", 120),
          yield* log("launch-" + id("b") + ".log", 60),
        ]
        // A launch may still be preparing. The latest launch keeps its logs for diagnosis.
        const recent = yield* log("launch-" + id("c") + ".log", 5)
        const latest = [
          yield* log("launch-" + id("d") + ".log", 1),
          yield* log("loader-" + id("d") + ".log", 1),
        ]
        const outside = world.root + "/../outside.log"
        yield* fs.writeFileString(outside, "keep")
        yield* fs.symlink(outside, world.root + "/launch-" + id("e") + ".log")
        yield* fs.makeDirectory(world.root + "/launch-" + id("f") + ".log")
        yield* log("notes.log", 120)

        const preview = yield* pruneLaunchLogs(false, now)
        // Listed by name.
        expect(preview.map((item) => item.path)).toEqual([...old, recent, ...latest].toSorted())
        expect(preview.every((item) => !item.removed)).toBe(true)
        expect(preview.map((item) => item.bytes)).toEqual([9, 9, 9, 9, 9, 9])
        for (const path of old) expect(yield* exists(path)).toBe(true)

        const applied = yield* pruneLaunchLogs(true, now)
        expect(applied.filter((item) => item.removed).map((item) => item.path)).toEqual(
          old.toSorted(),
        )
        expect(applied.filter((item) => !item.removed)).toMatchObject([
          { path: recent, keptBecause: "recent, may belong to a launch in progress" },
          { path: latest[0], keptBecause: "latest launch" },
          { path: latest[1], keptBecause: "latest launch" },
        ])
        for (const path of old) expect(yield* exists(path)).toBe(false)
        for (const path of [recent, ...latest, outside, world.root + "/notes.log"])
          expect(yield* exists(path)).toBe(true)
        expect(yield* exists(world.root + "/launch-" + id("f") + ".log")).toBe(true)
      }),
    )
  },
)
