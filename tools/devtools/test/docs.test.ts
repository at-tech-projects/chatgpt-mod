import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Path, type Scope } from "effect"

import { loadPluginGuides } from "../src/docs/plugin-guides.ts"

const run = <E>(program: Effect.Effect<void, E, BunServices.BunServices | Scope.Scope>) =>
  Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(BunServices.layer)))

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "devtools-guides-" })
  const write = (file: string, text: string) => {
    const target = path.join(root, file)
    return fs
      .makeDirectory(path.dirname(target), { recursive: true })
      .pipe(Effect.andThen(fs.writeFileString(target, text)))
  }
  const plugin = (folder: string, id: string) =>
    write(
      `plugins/${folder}/package.json`,
      JSON.stringify({
        version: "1.0.0",
        chatgptMod: { id, name: `Plugin ${id}`, entry: "index.ts" },
      }),
    )
  yield* plugin("demo", "demo")
  const page = (file: string, text: string) => write(`plugins/demo/docs/${file}`, text)
  return { root, plugin, page, write, load: loadPluginGuides(root) }
})

test("discovers official manifests, imports nested Markdown and never runs plugin code", () =>
  run(
    Effect.gen(function* () {
      const { load, plugin, page, write } = yield* fixture
      for (const dir of [
        "plugins/examples",
        "plugins/examples/ignored",
        "plugins/node_modules",
        "apps/demo",
      ]) {
        yield* write(`${dir}/package.json`, "invalid")
      }
      yield* write("plugins/demo/index.ts", 'throw new Error("never import this")')
      yield* write("plugins/other/package.json", JSON.stringify({ version: "1" }))
      const home =
        "# Start **here**\n\n[Usage](how/to%20use.md#example)\n\n[Web](https://example.invalid)"
      const usage =
        "# Usage\n\n[Back](../index.md) ![Pic](../image.png)\n\n`[sample](../../../out.md)`"
      yield* page("index.md", home)
      yield* page("image.png", "asset")
      yield* page("how/to use.md", usage)
      yield* page("alpha.md", "A paragraph")
      yield* page("node_modules/ignored.md", "")
      expect(yield* load).toEqual([
        {
          id: "demo",
          title: "Plugin demo",
          path: "plugins/demo/docs",
          pages: [
            { path: "index.md", title: "Start here", text: home },
            { path: "alpha.md", title: "alpha", text: "A paragraph" },
            { path: "how/to use.md", title: "Usage", text: usage },
          ],
        },
      ])
      yield* plugin("second", "another")
      yield* write("plugins/second/docs/index.md", "Second")
      expect((yield* load).map(({ id }) => id)).toEqual(["another", "demo"])
    }),
  ))

test("requires index.md and reports every empty page, even if it is not linked", () =>
  run(
    Effect.gen(function* () {
      const { load, page } = yield* fixture
      expect((yield* Effect.flip(load)).message).toContain("index.md")
      yield* page("page.md", "Help")
      expect((yield* Effect.flip(load)).message).toContain("index.md")
      yield* page("index.md", "  \r\n")
      expect((yield* Effect.flip(load)).message).toContain("index.md")
      yield* page("index.md", "Home")
      yield* page("nested/empty.md", "  ")
      expect((yield* Effect.flip(load)).message).toContain("nested/empty.md")
    }),
  ))

test.each([
  "[x](../outside.md)",
  "![x](%2e%2e/outside.png)",
  "[x](..%5Coutside.md)",
  "[x](file:///outside.md)",
  "[x](C:/outside.md)",
  "[x](/outside.md)",
  "[x][ref]\n\n[ref]: ../outside.md",
  '<a href="../outside.md">link</a>',
  "[x](missing.md)",
])("rejects links outside the catalog (case %#)", (markdown) =>
  run(
    Effect.gen(function* () {
      const { load, page, write } = yield* fixture
      yield* write("plugins/demo/outside.md", "not a guide")
      yield* page("index.md", markdown)
      expect((yield* Effect.flip(load)).message).toContain("index.md")
    }),
  ),
)

test("the catalog refuses a symbolic link before reading its target", () =>
  run(
    Effect.gen(function* () {
      const { load, page } = yield* fixture
      yield* page("index.md", "Home")
      yield* page("linked.md", "external")
      // Creating a real symlink requires a Windows privilege. Simulate only its metadata.
      const linked = load.pipe(
        Effect.updateService(FileSystem.FileSystem, (fs) => ({
          ...fs,
          lstat: (file) =>
            fs
              .lstat(file)
              .pipe(
                Effect.map((info) =>
                  file.endsWith("linked.md") ? { ...info, type: "SymbolicLink" as const } : info,
                ),
              ),
          readFileString: (file) =>
            file.endsWith("linked.md") ? Effect.die("followed a link") : fs.readFileString(file),
        })),
      )
      expect((yield* Effect.flip(linked)).message).toContain("linked.md")
    }),
  ))
