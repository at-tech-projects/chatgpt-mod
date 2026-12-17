import { expect, test } from "bun:test"

import { GALLERY_TAB_IDS } from "@chatgpt-mod/preview/gallery"
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, FileSystem, Layer, Path, Schema, type Scope } from "effect"
import { FetchHttpClient, type HttpClient } from "effect/http"

import { listScenes, sceneIndex } from "../src/serve/scenes.ts"
import { answerRequest, respondScene, serveScenes } from "../src/serve/server.ts"

const visualRoot = import.meta.dir + "/.."

// A temporary repository with one official and one example scene, plus the extra files given.
// The official one exports a function that becomes an action of the page API.
const repositoryWith = (extra: Record<string, string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const repo = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-scenes-" }),
    )
    const files = {
      "plugins/alpha/test/visual/board.visual.ts":
        'document.body.textContent = "Alpha"\nexport const ping = () => "pong"\n',
      "plugins/examples/demo/test/panel.visual.ts": 'document.body.textContent = "Demo"\n',
      ...extra,
    }
    for (const [file, content] of Object.entries(files)) {
      yield* fs.makeDirectory(path.dirname(path.join(repo, file)), { recursive: true })
      yield* fs.writeFileString(path.join(repo, file), content)
    }
    return repo
  })
const repository = repositoryWith({})

const run = <A, E>(
  effect: Effect.Effect<
    A,
    E,
    FileSystem.FileSystem | Path.Path | HttpClient.HttpClient | Scope.Scope
  >,
) =>
  Effect.runPromise(
    effect.pipe(
      Effect.scoped,
      Effect.provide(Layer.mergeAll(BunServices.layer, FetchHttpClient.layer)),
    ),
  )

// Serves the scenes of a repository on a free loopback port, as the scene server does.
const listen = (repo: string) =>
  Effect.gen(function* () {
    const serve = Effect.runPromiseWith(yield* Effect.context<FileSystem.FileSystem | Path.Path>())
    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          fetch: (request, running) =>
            serve(answerRequest(visualRoot, repo, running.port ?? 0, request)),
        }),
      ),
      (running) => Effect.promise(() => running.stop(true)),
    )
    return Number(server.url.port)
  })

const checkout = (repo: string, root?: string) =>
  respondScene(
    visualRoot,
    repo,
    new URL(
      "http://127.0.0.1/checkout" +
        (root === undefined ? "" : "?" + new URLSearchParams({ root }).toString()),
    ),
  )

test("answers /checkout with 200 for its own repository only, and names it", () =>
  run(
    Effect.gen(function* () {
      const path = yield* Path.Path
      const repo = yield* repository
      const own = yield* checkout(repo, path.join(repo, "plugins", ".."))
      expect(own.status).toBe(200)
      expect(yield* Effect.promise(() => own.text())).toBe(repo)
      const other = yield* checkout(repo, yield* repository)
      expect(other.status).toBe(409)
      expect(yield* Effect.promise(() => other.text())).toBe(repo)
      expect((yield* checkout(repo, path.join(repo, "missing"))).status).toBe(409)
      expect((yield* checkout(repo)).status).toBe(409)
    }),
  ))

test("refuses a port where the scene server of another checkout listens, and names it", () =>
  run(
    Effect.gen(function* () {
      const other = yield* repository
      const busy = yield* listen(other)
      const exit = yield* Effect.exit(serveScenes(visualRoot, busy))
      expect(Exit.isFailure(exit)).toBe(true)
      expect(String(exit)).toContain(`serves the scenes of another checkout (${other})`)
    }),
  ))

test("says when the scenes of this checkout are already served on the port", () =>
  run(
    Effect.gen(function* () {
      const path = yield* Path.Path
      const busy = yield* listen(path.resolve(visualRoot, "../.."))
      const exit = yield* Effect.exit(serveScenes(visualRoot, busy))
      expect(String(exit)).toContain("already serves the scenes of this checkout")
    }),
  ))

test("answers 403 to a request whose Host is not a loopback name of the server", () =>
  run(
    Effect.gen(function* () {
      const repo = yield* repository
      const port = String(yield* listen(repo))
      const ask = (address: string, host?: string) =>
        Effect.promise(async () => {
          const response = await fetch(
            `http://127.0.0.1:${port}${address}`,
            host === undefined ? {} : { headers: { host } },
          )
          return { status: response.status, body: await response.text() }
        })
      const own = `/checkout?${new URLSearchParams({ root: repo }).toString()}`
      for (const address of [own, "/scenes.json", "/scenes/gallery/forms?tab=forms"]) {
        const foreign = yield* ask(address, `attacker.example:${port}`)
        expect(foreign).toEqual({ status: 403, body: `host not allowed: attacker.example:${port}` })
        expect((yield* ask(address, "127.0.0.1:1")).status).toBe(403)
      }
      expect(yield* ask(own)).toEqual({ status: 200, body: repo })
      expect(yield* ask(own, `LocalHost:${port}`)).toEqual({ status: 200, body: repo })
    }),
  ))

test("lists the gallery tabs, then one scene per plugin entry in both themes", () =>
  run(
    Effect.gen(function* () {
      const index = sceneIndex(yield* listScenes(yield* repository))
      expect(index[0]).toEqual({
        id: "gallery/tokens",
        title: "Galerie du kit, tokens",
        plugin: null,
        themes: ["dark", "light"],
      })
      expect(index.filter((scene) => scene.plugin !== null)).toEqual([
        { id: "alpha/board", title: "alpha, board", plugin: "alpha", themes: ["dark", "light"] },
        { id: "demo/panel", title: "demo, panel", plugin: "demo", themes: ["dark", "light"] },
      ])
    }),
  ))

test("refuses a plugin scene whose id is the id of a gallery tab, case ignored", () =>
  run(
    Effect.gen(function* () {
      for (const [file, id] of [
        ["plugins/gallery/test/visual/forms.visual.ts", "gallery/forms"],
        ["plugins/examples/Gallery/test/Forms.visual.ts", "Gallery/Forms"],
      ] as const) {
        const repo = yield* repositoryWith({ [file]: 'document.body.textContent = "Mine"\n' })
        expect(yield* Effect.flip(listScenes(repo))).toMatchObject({
          _tag: "VisualRegression",
          message: `duplicate scene id: ${id}`,
        })
        for (const address of ["/scenes.json", "/scenes/gallery/forms?tab=forms"]) {
          const response = yield* respondScene(
            visualRoot,
            repo,
            new URL("http://127.0.0.1" + address),
          )
          expect(response.status).toBe(500)
          expect(yield* Effect.promise(() => response.text())).toContain(
            `duplicate scene id: ${id}`,
          )
        }
      }
    }),
  ))

// Windows can require additional privileges to create symbolic links.
test.skipIf(navigator.platform.startsWith("Win"))(
  "lists the same scene ids through a linked repository path",
  () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const repo = yield* repository
        const links = yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-scenes-link-" })
        const linked = path.join(links, "repo")
        yield* fs.symlink(repo, linked)
        const throughLink = (yield* listScenes(linked)).map(({ id }) => id)
        expect(throughLink).toEqual((yield* listScenes(repo)).map(({ id }) => id))
        expect(throughLink).toContain("alpha/board")
      }),
    ),
)

test("serves a scene page with the page API and its exported actions", () =>
  run(
    Effect.gen(function* () {
      const repo = yield* repository
      const url = new URL("http://127.0.0.1/scenes/alpha/board?theme=light")
      const response = yield* respondScene(visualRoot, repo, url)
      const html = yield* Effect.promise(() => response.text())
      expect(response.status).toBe(200)
      expect(html).toContain('globalThis.__scene = {\n  id: "alpha/board"')
      expect(html).toContain("globalThis.__scene.actions[name] = value")
      expect(html).toContain('"pong"')
      expect(html).toContain("globalThis.__scene.ready = true")
      expect(html).not.toContain('<div id="root">')
    }),
  ))

test("instruments official and example scenes only on request", () =>
  run(
    Effect.gen(function* () {
      const panel = "export const Panel = () => null"
      const repo = yield* repositoryWith({
        "plugins/alpha/test/visual/board.visual.ts":
          'export { Panel } from "../../src/views/panel.tsx"',
        "plugins/alpha/src/views/panel.tsx": panel,
        "plugins/examples/demo/test/panel.visual.ts": 'export { Panel } from "../src/panel.tsx"',
        "plugins/examples/demo/src/panel.tsx": panel,
      })
      for (const [id, source] of [
        ["alpha/board", "plugins/alpha/src/views/panel.tsx"],
        ["demo/panel", "plugins/examples/demo/src/panel.tsx"],
      ] as const) {
        const url = new URL("http://127.0.0.1/scenes/" + id)
        const plain = yield* respondScene(visualRoot, repo, url)
        expect(yield* Effect.promise(() => plain.text())).not.toContain("__isolateComponent")
        url.searchParams.set("component", "panel:Panel")
        const response = yield* respondScene(visualRoot, repo, url)
        const html = yield* Effect.promise(() => response.text())
        expect(html).toContain("__isolateComponent")
        expect(html).toContain(JSON.stringify(source))
      }
    }),
  ))

test("serves a gallery tab in the kit container with the page API", () =>
  run(
    Effect.gen(function* () {
      const repo = yield* repository
      const url = new URL("http://127.0.0.1/scenes/gallery/forms?theme=dark&tab=forms")
      const response = yield* respondScene(visualRoot, repo, url)
      const html = yield* Effect.promise(() => response.text())
      expect(response.status).toBe(200)
      expect(html).toContain('<div id="root"></div>')
      expect(html).toContain('globalThis.__scene = {\n  id: "gallery/forms"')
      expect(html).toContain("globalThis.__scene.ready = true")
    }),
  ))

test("adds the gallery tab to the address and rejects an unknown scene", () =>
  run(
    Effect.gen(function* () {
      const repo = yield* repository
      const gallery = yield* respondScene(
        visualRoot,
        repo,
        new URL("http://127.0.0.1/scenes/gallery/forms?theme=dark"),
      )
      expect(gallery.status).toBe(302)
      expect(gallery.headers.get("location")).toBe(
        "http://127.0.0.1/scenes/gallery/forms?theme=dark&tab=forms",
      )
      const missing = yield* respondScene(
        visualRoot,
        repo,
        new URL("http://127.0.0.1/scenes/alpha/none"),
      )
      expect(missing.status).toBe(404)
      const malformed = yield* respondScene(
        visualRoot,
        repo,
        new URL("http://127.0.0.1/scenes/%E0%A4%A"),
      )
      expect(malformed.status).toBe(404)
      expect(yield* Effect.promise(() => malformed.text())).toBe("unknown scene: /scenes/%E0%A4%A")
      const index = yield* respondScene(visualRoot, repo, new URL("http://127.0.0.1/scenes.json"))
      const listed = yield* Schema.decodeUnknownEffect(
        Schema.Array(Schema.Struct({ id: Schema.String })),
      )(yield* Effect.promise(() => index.json()))
      expect(listed.map(({ id }) => id)).toEqual([
        ...GALLERY_TAB_IDS.map((tab) => `gallery/${tab}`),
        "alpha/board",
        "demo/panel",
      ])
    }),
  ))

test("answers 500 with the bundler message when a scene does not build", () =>
  run(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const repo = yield* repository
      yield* fs.writeFileString(
        repo + "/plugins/alpha/test/visual/board.visual.ts",
        'import "./missing.ts"\n',
      )
      const response = yield* respondScene(
        visualRoot,
        repo,
        new URL("http://127.0.0.1/scenes/alpha/board"),
      )
      expect(response.status).toBe(500)
      expect(yield* Effect.promise(() => response.text())).toContain("PageBuildError")
    }),
  ))
