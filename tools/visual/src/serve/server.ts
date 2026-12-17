import { Console, Effect, FileSystem, Option, Path, Schema } from "effect"
import { HttpClient } from "effect/http"

import { readFixture } from "../scenarios/build.ts"
import { scenePage } from "./page.ts"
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

const realPath = (file: string) =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.realPath(file)),
    Effect.option,
  )

/**
 * Answers /checkout?root=<path> with the repository the server bundles from: 200 when the path
 * names that repository, 409 otherwise. Playwright reuses a server only when this address
 * answers 200, so a server started from another checkout is never reused.
 */
const answerCheckout = (repo: string, url: URL) =>
  Effect.gen(function* () {
    const asked = url.searchParams.get("root")
    const own = yield* realPath(repo)
    const other = asked === null ? Option.none() : yield* realPath(asked)
    const same = Option.isSome(own) && Option.isSome(other) && own.value === other.value
    return text(
      Option.getOrElse(own, () => repo),
      same ? 200 : 409,
    )
  })

/**
 * Each request lists and bundles again: a reused server never serves a stale scene, and an
 * edited view shows up on the next run. A build error answers 500 with the bundler logs.
 */
export const respondScene = (root: string, repo: string, url: URL) =>
  Effect.gen(function* () {
    if (url.pathname === "/checkout") return yield* answerCheckout(repo, url)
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
    const html = yield* scenePage(
      yield* readFixture(root),
      scene,
      url.searchParams.get("component"),
    )
    return new Response(html, { headers: headers("text/html; charset=utf-8") })
  }).pipe(Effect.catch((error) => Effect.succeed(text(String(error), 500))))

/**
 * Answers a request received by the server listening on `port`. Only the loopback names of the
 * server are accepted as Host: a page of another site that points its own name at 127.0.0.1
 * (DNS rebinding) gets 403 and reads neither the checkout path nor the scenes.
 */
export const answerRequest = (root: string, repo: string, port: number, request: Request) => {
  const host = request.headers.get("host")?.toLowerCase()
  const allowed = [`127.0.0.1:${String(port)}`, `localhost:${String(port)}`]
  return host !== undefined && allowed.includes(host)
    ? respondScene(root, repo, new URL(request.url))
    : Effect.succeed(text(`host not allowed: ${host ?? "none"}`, 403))
}

/**
 * Explains a port that cannot be bound when a scene server already listens there: the one of
 * this checkout, or the one of another checkout, named. Any other cause keeps its error.
 */
const explainBusyPort = (port: number, repo: string, error: SceneServerError) =>
  HttpClient.get(`http://127.0.0.1:${String(port)}/checkout`, { urlParams: { root: repo } }).pipe(
    Effect.flatMap((response) =>
      Effect.map(response.text, (owner) => ({ status: response.status, owner })),
    ),
    Effect.option,
    Effect.flatMap((answer) => {
      if (Option.isNone(answer)) return Effect.fail(error)
      const { status, owner } = answer.value
      if (status === 200)
        return Effect.fail(
          new SceneServerError({
            message: `port ${String(port)} already serves the scenes of this checkout (${owner})`,
          }),
        )
      if (status === 409)
        return Effect.fail(
          new SceneServerError({
            message:
              `port ${String(port)} serves the scenes of another checkout (${owner}). ` +
              `Stop that server to serve or test the scenes of ${repo}.`,
          }),
        )
      return Effect.fail(error)
    }),
  )

/** Serves every scene on 127.0.0.1 until interrupted (docs/specs/playwright-components.md). */
export const serveScenes = (root: string, port: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const path = yield* Path.Path
      const repo = path.resolve(root, "../..")
      const run = Effect.runPromiseWith(yield* Effect.context<FileSystem.FileSystem | Path.Path>())
      const server = yield* Effect.acquireRelease(
        Effect.try({
          try: () =>
            Bun.serve({
              hostname: "127.0.0.1",
              port,
              fetch: (request, running) =>
                run(answerRequest(root, repo, running.port ?? port, request)),
            }),
          catch: (cause) => new SceneServerError({ message: String(cause) }),
        }).pipe(Effect.catch((error) => explainBusyPort(port, repo, error))),
        (running) => Effect.promise(() => running.stop(true)),
      )
      yield* Console.log(`Scenes: ${String(server.url)}scenes.json`)
      return yield* Effect.never
    }),
  )
