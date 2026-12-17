import { expect, test } from "bun:test"

import { type CdpSession, evaluateOn } from "@chatgpt-mod/cdp"
import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Layer, Option, Path, Schedule, Schema } from "effect"
import { FetchHttpClient } from "effect/http"

import { findBrowser, launchBrowser } from "../src/capture/browser.ts"
import { answerRequest } from "../src/serve/server.ts"

const visualRoot = import.meta.dir + "/.."

// The Chromium of the visual suite. Without one, this page test is skipped.
const browser = await Effect.runPromise(
  findBrowser.pipe(Effect.option, Effect.provide(BunServices.layer)),
)

// A browser profile of its own for each run. Two Chrome processes on one profile never both
// report a port, so overlapping runs in one checkout must not share it. Acquired before the
// browser, it is removed once the browser's scope has awaited its exit. On Windows, processes of
// the browser can hold its files a little longer, so the removal is retried for a few seconds and
// then given up, leaving the folder in the temporary directory.
const runProfile = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* Effect.acquireRelease(
    fs.makeTempDirectory({ prefix: "chatgpt-mod-browser-" }),
    (directory) =>
      fs
        .remove(directory, { recursive: true })
        .pipe(Effect.retry({ schedule: Schedule.spaced("250 millis"), times: 12 }), Effect.ignore),
  )
})

const scenes = {
  "plugins/alpha/test/visual/board.visual.ts": [
    'document.body.textContent = "Alpha"',
    'export const ping = () => "pong"',
    "export const later = async (value: number) => value * 2",
    'export const label = "not an action"',
  ].join("\n"),
  "plugins/alpha/test/forward.visual.ts": 'export { registered } from "../src/panel.tsx"',
  "plugins/alpha/src/panel.tsx": [
    "export const registered = Panel",
    "export function Panel() { return null }",
  ].join("\n"),
  "plugins/alpha/test/repeated.visual.ts": 'import "../src/repeated.tsx"',
  "plugins/alpha/src/repeated.tsx": [
    `import { createElement as h } from ${JSON.stringify(Bun.resolveSync("react", import.meta.dir))}`,
    `import { createRoot } from ${JSON.stringify(Bun.resolveSync("react-dom/client", import.meta.dir))}`,
    'function Item({ label }) { return label === "hidden" ? h("span", { style: { visibility: "hidden" } }, label) : label }',
    'const host = document.body.appendChild(document.createElement("main"))',
    'createRoot(host).render(["hidden", "visible"].map(label => h(Item, { key: label, label })))',
  ].join("\n"),
  "plugins/beta/test/visual/broken.visual.ts": 'throw new Error("scene failed to load")\n',
}

// Serves the scenes of a temporary repository on loopback, as the scene server does.
const serveRepository = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const repo = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-page-" }),
  )
  for (const [file, content] of Object.entries(scenes)) {
    yield* fs.makeDirectory(path.dirname(path.join(repo, file)), { recursive: true })
    yield* fs.writeFileString(path.join(repo, file), content)
  }
  const run = Effect.runPromiseWith(yield* Effect.context<FileSystem.FileSystem | Path.Path>())
  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: (request, running) =>
          run(answerRequest(visualRoot, repo, running.port ?? 0, request)),
      }),
    ),
    (running) => Effect.promise(() => running.stop(true)),
  )
  return String(server.url)
})

const SceneState = Schema.Struct({
  id: Schema.String,
  theme: Schema.String,
  ready: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  actions: Schema.Array(Schema.String),
})

// Opens a scene and waits until it is ready or has failed, then reads its page API.
const openScene = (session: CdpSession, url: string) =>
  Effect.gen(function* () {
    yield* session.send("Page.navigate", { url })
    yield* evaluateOn(
      session,
      `location.href === ${JSON.stringify(url)} &&
        (globalThis.__scene?.ready === true || globalThis.__scene?.error != null)`,
    ).pipe(
      Effect.repeat({ schedule: Schedule.spaced("50 millis"), until: (done) => done === true }),
      Effect.timeout("10 seconds"),
    )
    const state = yield* evaluateOn(
      session,
      `({ ...globalThis.__scene, actions: Object.keys(globalThis.__scene.actions) })`,
    )
    return yield* Schema.decodeUnknownEffect(SceneState)(state)
  })

test.skipIf(Option.isNone(browser))(
  "a served scene exposes its actions, then reports ready or its load error",
  () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const base = yield* serveRepository
        const profile = yield* runProfile
        const session = yield* launchBrowser(Option.getOrThrow(browser), profile)

        const board = yield* openScene(session, `${base}scenes/alpha/board?theme=light`)
        expect(board).toEqual({
          id: "alpha/board",
          theme: "light",
          ready: true,
          error: null,
          actions: ["later", "ping"],
        })
        expect(yield* evaluateOn(session, "globalThis.__scene.actions.ping()")).toBe("pong")
        expect(yield* evaluateOn(session, "globalThis.__scene.actions.later(21)")).toBe(42)

        const forward = yield* openScene(
          session,
          base + "scenes/alpha/forward?component=panel:Panel",
        )
        expect(forward).toMatchObject({ ready: true, error: null, actions: ["registered"] })
        expect(yield* evaluateOn(session, "typeof globalThis.__isolateComponent")).toBe("function")

        const repeated = yield* openScene(
          session,
          base + "scenes/alpha/repeated?component=repeated:Item",
        )
        expect(repeated).toMatchObject({ ready: true, error: null })
        expect(
          yield* evaluateOn(
            session,
            'globalThis.__isolateComponent(document.querySelector("main")); document.body.textContent',
          ),
        ).toBe("visible")

        const broken = yield* openScene(session, `${base}scenes/beta/broken`)
        expect(broken).toMatchObject({ id: "beta/broken", theme: "dark", ready: false })
        expect(broken.error).toContain("scene failed to load")

        const gallery = yield* openScene(
          session,
          `${base}scenes/gallery/forms?theme=light&tab=forms`,
        )
        expect(gallery).toEqual({
          id: "gallery/forms",
          theme: "light",
          ready: true,
          error: null,
          actions: [],
        })
        expect(
          yield* evaluateOn(session, 'document.querySelector("#root").childElementCount > 0'),
        ).toBe(true)
      }).pipe(
        Effect.scoped,
        Effect.provide(Layer.mergeAll(BunServices.layer, FetchHttpClient.layer)),
      ),
    ),
  30_000,
)
