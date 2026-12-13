import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem } from "effect"

import { checkSdkDocs } from "../src/docs/sdk-changes.ts"

const source = "packages/sdk/src/testing/new file.ts"

const check = (diff: string[], untracked: string[], { base = "HEAD", staged = false } = {}) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.makeTempDirectoryScoped()
      const calls: string[] = []
      const result = yield* Effect.result(
        checkSdkDocs(root, { base, staged }, (dir, args) => {
          expect(dir).toBe(root)
          const [command] = args
          if (command === "diff") {
            calls.push(command)
            expect(args).toContain(`${base}^{tree}`)
            expect(args).toContain("--no-renames")
            expect(args.includes("--cached")).toBe(staged)
            return Effect.succeed(diff)
          }
          expect(command).toBe("ls-files")
          expect(args).toContain("--others")
          expect(args).toContain("--exclude-standard")
          calls.push("ls-files")
          return Effect.succeed(untracked)
        }),
      )
      expect(calls).toEqual(staged ? ["diff"] : ["diff", "ls-files"])
      return result
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )

test("a clean checkout and changes outside sdk/src pass without new documentation", async () => {
  expect((await check([], []))._tag).toBe("Success")
  expect((await check(["M", "packages/sdk/test/api.ts"], ["packages/sdk/src-old/x"]))._tag).toBe(
    "Success",
  )
})

test.each(["A", "M", "D"])(
  "tracked SDK changes (%s) require a documentation edit",
  async (status) => {
    const result = await check([status, source, "D", "docs/specs/old.md"], ["docs/other/note.md"], {
      base: "origin/main",
    })
    expect(result._tag).toBe("Failure")
    if (result._tag === "Failure") expect(result.failure.message).toContain(source)
  },
)

test("SDK package exports cannot change without a reference update", async () => {
  const files = ["M", "packages/sdk/package.json"]
  expect((await check(files, []))._tag).toBe("Failure")
  expect((await check(files, ["docs/sdk/exports.md"]))._tag).toBe("Success")
})

test("an untracked SDK file cannot be hidden behind plugin documentation", async () => {
  expect((await check([], [source, "plugins/demo/docs/index.md"]))._tag).toBe("Failure")
})

test("--staged checks only the index and never looks up untracked files", async () => {
  const guide = "docs/specs/api.md"
  expect((await check(["A", source], [guide], { staged: true }))._tag).toBe("Failure")
  expect((await check([], [source], { staged: true }))._tag).toBe("Success")
  const indexed = await check(["M", source, "A", guide], [], { staged: true, base: "origin/main" })
  expect(indexed._tag).toBe("Success")
})

test("an ADR alone cannot document an SDK change, whether tracked or untracked", async () => {
  const adr = "docs/adr/0042-decision.md"
  const result = await check(["M", adr], [source])
  expect(result._tag).toBe("Failure")
  if (result._tag === "Failure") expect(result.failure.message).toContain("docs/specs or docs/sdk")
  expect((await check(["M", source], [adr]))._tag).toBe("Failure")
})

test.each(["specs", "sdk"])("updated or new Markdown under docs/%s counts", async (dir) => {
  const guide = `docs/${dir}/nested/new.md`
  expect((await check(["M", guide], [source]))._tag).toBe("Success")
  expect((await check(["M", source], [guide]))._tag).toBe("Success")
})

test("a Git error cannot be mistaken for a clean checkout", async () => {
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.makeTempDirectoryScoped()
      return yield* Effect.result(checkSdkDocs(root, { base: "missing-revision" }))
    }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  )
  expect(result._tag).toBe("Failure")
})
