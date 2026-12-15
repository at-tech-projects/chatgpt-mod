import { Console, Effect, FileSystem, Option, Path, Schema } from "effect"

import { readFixture, scenePage } from "./page.ts"
import { listScenes, sceneIndex } from "./scenes.ts"

class SceneServerError extends Schema.TaggedError<
  SceneServerError,
  { readonly brand: unique symbol }
>()("SceneServerError", { message: Schema.String }) {}

const headers = (type: string) => ({
  "Content-Type": type,
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
})
const text = (body: string, status: number) =>
  new Response(body, { status, headers: headers("text/plain; charset=utf-8") })
// A malformed escape cannot name a scene, so it answers like an unknown one.
const decodeId = Option.liftThrowable(decodeURIComponent)

/**
 * Each request lists and bundles again: a reused server never serves a stale scene, and an
 * edited view shows up on the next run. A build error answers 500 with the bundler logs.
 */
export const respondScene = (root: string, repo: string, url: URL) =>
  Effect.gen(function* () {
    const scenes = yield* listScenes(repo)
    if (url.pathname === "/scenes.json")
      return Response.json(sceneIndex(scenes), { headers: headers("application/json") })
    const id = decodeId(url.pathname.replace(/^\/scenes\//u, ""))
    const scene =
      url.pathname.startsWith("/scenes/") && Option.isSome(id)
        ? scenes.find((item) => item.id === id.value)
        : undefined
    if (scene === undefined) return text(`unknown scene: ${url.pathname}`, 404)
    if (scene.tab !== undefined && url.searchParams.get("tab") !== scene.tab) {
      const target = new URL(url)
      target.searchParams.set("tab", scene.tab)
      return Response.redirect(target.href, 302)
    }
    const html = yield* scenePage(yield* readFixture(root), scene)
    return new Response(html, { headers: headers("text/html; charset=utf-8") })
  }).pipe(Effect.catch((error) => Effect.succeed(text(String(error), 500))))

/** Serves every scene on 127.0.0.1 until interrupted (docs/specs/playwright-components.md). */
export const serveScenes = (root: string, port: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const path = yield* Path.Path
      const repo = yield* (yield* FileSystem.FileSystem).realPath(path.resolve(root, "../.."))
      const run = Effect.runPromiseWith(yield* Effect.context<FileSystem.FileSystem | Path.Path>())
      const server = yield* Effect.acquireRelease(
        Effect.try({
          try: () =>
            Bun.serve({
              hostname: "127.0.0.1",
              port,
              fetch: (request) => run(respondScene(root, repo, new URL(request.url))),
            }),
          catch: (cause) => new SceneServerError({ message: String(cause) }),
        }),
        (running) => Effect.promise(() => running.stop(true)),
      )
      yield* Console.log(`Scenes: ${String(server.url)}scenes.json`)
      return yield* Effect.never
    }),
  )
