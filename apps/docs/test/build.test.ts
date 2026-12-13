import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Path, type Scope } from "effect"

import { generate, writeSite } from "../src/build.ts"
import { parseIndex, search } from "../src/content/search.ts"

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
      expect(files.get("/llms-full.txt")).toContain(
        detail.replace("../index.md", "/plugins/demo/docs/index.md"),
      )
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
      {
        title: "Présentation",
        text: "délégation: openSession",
        section: "SDK",
        audience: "SDK",
        href: "/a/",
      },
      {
        title: "Délégation",
        text: "openSession",
        section: "SDK",
        audience: "SDK",
        href: "/b/#delegation",
      },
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

test("keeps flat routes and Markdown exports for spec subfolders", () =>
  run(
    Effect.gen(function* () {
      const { write, build } = yield* fixture
      const example = '[Étape](v1/index.md#etape-un "Titre")'
      const group = [
        "# Groupe",
        example,
        "[Annexe][annexe]",
        '[annexe]: <../other/index.md#annexe> "Référence"',
        "Exemple `" + example + "`.",
        "~~~md\n" + example + "\n~~~",
        "    " + example,
        "[Code](../../../packages/sdk/package.json)",
      ].join("\n\n")
      const version =
        "# Version\n\n## Étape un\n\n[Ancre](#etape-un) · [Groupe](../index.md) · [Hooks](../../hooks.md)"
      const decision = "# Décision\n\n[Version](../specs/group/v1/index.md#etape-un)"
      const code =
        "https://github.com/at-tech-projects/chatgpt-mod/blob/HEAD/packages/sdk/package.json"
      const research =
        "https://github.com/at-tech-projects/chatgpt-mod/blob/HEAD/docs/research/notes.md"
      const hooks =
        "# hooks\n\n[Groupe](group/index.md) · [Version](group/v1/) · [Notes](../research/notes.md#detail)"
      const exportedHooks = `# hooks\n\n[Groupe](/docs/specs/group.md) · [Version](/docs/specs/group-v1.md) · [Notes](${research}#detail)`
      const exportedGroup = group
        .replace(example, example.replace("v1/index.md", "/docs/specs/group-v1.md"))
        .replace("../other/index.md", "/docs/specs/other.md")
        .replace("../../../packages/sdk/package.json", code)
      yield* write("docs/specs/group/index.md", group)
      yield* write("docs/specs/group/v1/index.md", version)
      yield* write("docs/specs/other/index.md", "# Autre\n\n## Annexe")
      yield* write("docs/research/notes.md", "# Notes\n\n## Détail")
      yield* write("docs/specs/hooks.md", hooks)
      yield* write("docs/adr/0001.md", decision)
      const files = yield* build("# Guide")
      expect(files.get("/sdk/group/")).toContain('href="/sdk/group-v1/#etape-un"')
      expect(files.get("/sdk/group-v1/")).toContain('id="etape-un"')
      expect(files.get("/sdk/hooks/")).toContain('href="/sdk/group/"')
      expect(files.get("/sdk/hooks/")).toContain('href="/sdk/group-v1/"')
      expect(files.get("/sdk/group-v1/")).toContain('href="/sdk/group/"')
      expect(files.get("/sdk/group-v1/")).toContain('href="/sdk/hooks/"')
      expect(files.has("/sdk/group/v1/")).toBe(false)
      const exportedVersion = version
        .replace("../index.md", "/docs/specs/group.md")
        .replace("../../hooks.md", "/docs/specs/hooks.md")
      const exportedDecision = decision.replace(
        "../specs/group/v1/index.md",
        "/docs/specs/group-v1.md",
      )
      expect(files.get("/docs/specs/group-v1.md")).toBe(exportedVersion)
      expect(files.get("/docs/specs/group.md")).toBe(exportedGroup)
      expect(files.get("/docs/specs/hooks.md")).toBe(exportedHooks)
      expect(files.get("/docs/adr/0001.md")).toBe(exportedDecision)
      const full = files.get("/llms-full.txt")
      expect(full).toContain(exportedGroup)
      expect(full).toContain(
        exportedVersion.replace("(#etape-un)", "(/docs/specs/group-v1.md#etape-un)"),
      )
      expect(full).toContain(exportedHooks)
      expect(full).toContain(exportedDecision)
      expect(files.has("/docs/specs/group/v1/index.md")).toBe(false)
      expect(files.has("/docs/specs/group/v1.md")).toBe(false)
      expect(files.get("/sdk/group-v1/")).toContain('href="/docs/specs/group-v1.md"')
      expect(files.get("/llms.txt")).toContain("(/docs/specs/group-v1.md)")
      expect(files.get("/search.json")).toContain('"/sdk/group-v1/#etape-un"')
      const isolated = yield* Effect.flip(
        build("# Guide\n\n[Version](../../../docs/specs/group/v1/index.md#etape-un)"),
      )
      expect(isolated.message).toContain("Invalid link in plugins/demo/docs/index.md")
      yield* write("docs/specs/group-v1.md", "# Doublon")
      expect((yield* Effect.flip(build("# Guide"))).message).toContain("duplicate route")
    }),
  ))

test("keeps the SDK self-contained while preserving engineering bookmarks and the full export", () =>
  run(
    Effect.gen(function* () {
      const { write, build } = yield* fixture
      yield* write("docs/engineering/demo/index.md", "# Démo interne\n\nChoix de maintenance")
      yield* write("docs/engineering/demo/v1/index.md", "# Historique\n\n[Détail](../index.md)")
      yield* write("docs/specs/documentation.md", "# Publier un guide")
      const files = yield* build("# Guide\n\nParcours utilisateur")
      const sdk = files.get("/llms-sdk.txt")
      expect(sdk).toContain("1.0.4")
      expect(sdk).toContain("Source [/docs/sdk/nested/tools.md]")
      expect(sdk).toContain("# plugin-api")
      for (const label of [
        "Choix de maintenance",
        "Parcours utilisateur",
        "# Décision",
        "Projets",
        "Publier un guide",
      ]) {
        expect(sdk).not.toContain(label)
        expect(files.get("/llms-full.txt")).toContain(label)
      }
      expect(files.get("/llms.txt")).toContain("[SDK seul](/llms-sdk.txt)")
      expect(files.get("/sdk/plugin-api/")).not.toContain("Démo interne")
      expect(files.get("/architecture/")).toContain("Démo interne")
      expect(files.get("/plugins/")).not.toContain("Démo interne")
      expect(files.get("/sdk/demo-v1/")).toContain('href="/architecture/engineering/demo/v1/"')
      expect(files.get("/docs/specs/demo.md")).toContain("/docs/engineering/demo/index.md")
      expect(files.get("/search.json")).not.toContain("/sdk/demo/")
      expect(files.get("/llms.txt")).not.toContain("/docs/specs/demo.md")
      yield* write("docs/specs/extra.md", "# Lecture\n\nVoir DÉMO.")
      expect((yield* Effect.flip(build("# Guide"))).message).toContain("docs/specs/extra.md")
      yield* write(
        "docs/specs/extra.md",
        "# Lire le code\n\n[Code](../../plugins/demo/src/index.ts)",
      )
      expect((yield* Effect.flip(build("# Guide"))).message).toContain("Plugin reference")
      yield* write("docs/specs/extra.md", "# Lire les données")
      yield* write("docs/sdk/bad.md", "# Voir demo")
      expect((yield* Effect.flip(build("# Guide"))).message).toContain("docs/sdk/bad.md")
    }),
  ))

test("searches qualified calls, separate table cells and all three audiences", () =>
  run(
    Effect.gen(function* () {
      const { write, build } = yield* fixture
      yield* write(
        "docs/specs/sessions.md",
        "# Sessions\n\n## Démarrer\n\n| Appel | But |\n| --- | --- |\n| `createGuarded()` | L’accès local |",
      )
      yield* write("docs/adr/0001.md", "# Accès local historique")
      const files = yield* build("# Accès local\n\nOuvrir le menu")
      const index = parseIndex(JSON.parse(String(files.get("/search.json"))))
      const matches = search(index, "Sessions.createGuarded()")
      expect(matches.map((entry) => entry.href)).toEqual(["/sdk/sessions/#demarrer"])
      expect(matches[0]?.text).toContain("createGuarded() L’accès local")
      expect(new Set(search(index, "ACCES local").map((entry) => entry.audience))).toEqual(
        new Set(["SDK", "Architecture", "Plugins"]),
      )
      expect(search(index, "l'acces", "SDK")).toEqual(matches)
      expect(search(index, "acces", "Plugins").map((entry) => entry.href)).toEqual([
        "/plugins/demo/",
      ])
      expect(search(index, "introuvable")).toEqual([])
    }),
  ))
