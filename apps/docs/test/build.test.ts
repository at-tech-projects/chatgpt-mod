import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Path, type Scope } from "effect"

import { generate, writeSite } from "../src/build.ts"
import { search } from "../src/search.ts"

const run = <E>(program: Effect.Effect<void, E, BunServices.BunServices | Scope.Scope>) =>
  Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(BunServices.layer)))

const detail =
  "# Utilisation\n\n## Démarrer ici\n\nCommande unique\n\n[Retour](../index.md)\n\n~~~tsx\n<Widget />\n~~~"
const demo = (text: string) => ({
  id: "demo",
  title: "Démo",
  path: "plugins/demo/docs",
  pages: [
    { path: "index.md", title: "Prise en main", text },
    { path: "guide/page 2.md", title: "Utilisation", text: detail },
  ],
})

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "portal-test-" })
  const write = (file: string, text: string) => {
    const target = path.join(root, file)
    return fs
      .makeDirectory(path.dirname(target), { recursive: true })
      .pipe(Effect.andThen(fs.writeFileString(target, text)))
  }
  yield* write("packages/sdk/package.json", '{"version":"1.0.4"}')
  yield* write("docs/roadmap.md", "# Projets")
  yield* write("docs/adr/0001.md", "# Décision")
  for (const name of ["plugin-api", "ui-kit", "registry", "hooks", "session-control"])
    yield* write(`docs/specs/${name}.md`, `# ${name}\n\n[Décision](../adr/0001.md)`)
  yield* write("docs/sdk/nested/tools.md", "# Outils")
  yield* write("plugins/demo/docs/picture.png", "image")
  return {
    root,
    write,
    fs,
    path,
    build: (text: string) => generate(root, JSON.stringify([demo(text)])),
  }
})

test("builds a static portal from the catalog, with safe HTML, links, search and Markdown exports", () =>
  run(
    Effect.gen(function* () {
      const { root, write, fs, path, build } = yield* fixture
      const text =
        "# Bienvenue\n\n<script>alert(1)</script>\n\n![Vue](picture.png)\n\n[Suite](guide/page%202.md#demarrer-ici)"
      const files = yield* build(text)
      const home = files.get("/plugins/demo/")
      expect(home).toContain("&lt;script&gt;")
      expect(home).not.toContain("<script>alert")
      expect(home).toContain("/plugins/demo/guide/page 2/#demarrer-ici")
      expect(files.has("/plugins/demo/docs/picture.png")).toBe(true)
      expect(files.get("/plugins/")).toContain("Démo")
      expect(files.get("/sdk/reference/nested/tools/")).toContain("Outils")
      expect(files.get("/plugins/demo/guide/page 2/")).toContain('id="demarrer-ici"')
      expect(files.get("/plugins/demo/guide/page 2/")).toContain("&lt;")
      expect(files.get("/llms.txt")).toContain("1.0.4")
      expect(files.get("/llms.txt")).toContain("/plugins/demo/docs/guide/page%202.md")
      expect(files.get("/llms-full.txt")).toContain(detail)
      expect(files.get("/plugins/demo/docs/index.md")).toBe(text)
      expect(files.get("/search.json")).toContain("Commande unique")
      yield* write("out/kept.txt", "unchanged")
      yield* writeSite(path.join(root, "out"), files)
      const read = (name: string) => fs.readFileString(path.join(root, "out", name))
      expect(home).toBe(yield* read("plugins/demo/index.html"))
      expect(yield* read("kept.txt")).toBe("unchanged")
      expect(yield* read("index.html")).toContain("SDK de plugins")
      const updated = yield* generate(root, "[]")
      expect(updated.has("/plugins/demo/")).toBe(false)
      expect(updated.get("/llms.txt")).not.toContain("plugins/demo")
      expect(updated.get("/search.json")).not.toContain("Commande unique")
    }),
  ))

test("renders remote image labels and inline HTML as inert text, with distinct heading IDs", () =>
  run(
    Effect.gen(function* () {
      const { build } = yield* fixture
      const files = yield* build(
        "# Guide\n\n## Détail\n\n![Externe](https://example.invalid/x.png)\n\n## Détail\n\nTexte <iframe src='https://example.invalid'></iframe>",
      )
      const page = files.get("/plugins/demo/")
      expect(page).toContain("Externe")
      expect(page).not.toContain('src="https://example.invalid/x.png"')
      expect(page).not.toContain("<iframe")
      expect(page).toContain('id="detail-1"')
      expect(files.get("/search.json")).toContain("/plugins/demo/#detail-1")
    }),
  ))

test.each([
  "[x](javascript:alert)",
  "[x](../outside.md)",
  "[x](ghost.md)",
  "[x](#inconnue)",
  "![x](%2e%2e/out.png)",
])("rejects invalid destinations %s", (markdown) =>
  run(
    Effect.gen(function* () {
      const { build } = yield* fixture
      const result = yield* Effect.flip(build(markdown))
      expect(result.message).toContain("plugins/demo/docs/index.md")
    }),
  ),
)

test("rejects path traversal in catalog data and duplicate routes", () =>
  run(
    Effect.gen(function* () {
      const { root } = yield* fixture
      const plugin = demo("# Valid")
      const bad = {
        ...plugin,
        pages: [...plugin.pages, { path: "../bad.md", text: "X", title: "X" }],
      }
      expect((yield* Effect.result(generate(root, JSON.stringify([bad]))))._tag).toBe("Failure")
      expect(
        (yield* Effect.flip(generate(root, JSON.stringify([plugin, plugin])))).message,
      ).toContain("duplicate route")
    }),
  ))

test("local search handles accents and prioritizes headings over code mentions", () => {
  const results = search(
    [
      { title: "Présentation", text: "délégation: openSession", section: "SDK", href: "/a/" },
      { title: "Délégation", text: "openSession", section: "SDK", href: "/b/#delegation" },
    ],
    "DELEGATION opensession",
  )
  expect(results.map((entry) => entry.href)).toEqual(["/b/#delegation", "/a/"])
})

test("renders local diagrams in SDK and plugin guides without embedding active markup", () =>
  run(
    Effect.gen(function* () {
      const { write, build } = yield* fixture
      const diagram = "~~~mermaid\nsequenceDiagram\n  A->>B: Remettre le dossier\n~~~"
      yield* write("docs/specs/sequence.md", "# SDK\n\n" + diagram)
      const files = yield* build("# Guide\n\n" + diagram + "\n\n~~~ts\nlet a\n~~~")
      for (const route of ["/sdk/sequence/", "/plugins/demo/"]) {
        const html = String(files.get(route))
        const image = html.match(/data:image\/svg\+xml;charset=utf-8,([^"]+)/gu)
        expect(image).toHaveLength(1)
        const svg = decodeURIComponent(image?.[0]?.split(",")[1] ?? "")
        expect(svg).toContain("Remettre le dossier")
        expect(svg).not.toContain("@import")
        expect(html).toContain("Source Mermaid")
        expect(html).not.toContain('<g class="message"')
      }
      expect(files.get("/llms-full.txt")).toContain(diagram)
      expect(files.get("/search.json")).toContain("Remettre le dossier")
    }),
  ))
