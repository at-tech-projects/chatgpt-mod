import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, Path } from "effect"
import { Command, Flag } from "effect/cli"

import { generate, writeSite } from "./build.ts"
import { SiteError } from "./content/sources.ts"
import type { Files } from "./render/site.tsx"

const root = Path.Path.pipe(Effect.map((path) => path.resolve(import.meta.dir, "../../..")))

const build = Command.make("build", {}, () =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const files = yield* generate(yield* root)
    const out = path.resolve(import.meta.dir, "../dist")
    yield* writeSite(out, files)
    const count = [...files.keys()].filter((file) => file.endsWith("/")).length
    yield* Console.log(`${String(count)} pages checked and written to ${out}`)
  }),
)

const respond = (files: Files, url: string) => {
  const body = files.get(url)
  if (body === undefined) return new Response("Page introuvable", { status: 404 })
  const type = url.endsWith("/") ? "text/html; charset=utf-8" : Bun.file(url).type
  return new Response(typeof body === "string" ? body : new Uint8Array(body), {
    headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  })
}

const dev = Command.make(
  "dev",
  { port: Flag.Int("port").pipe(Flag.withDefault(4173)) },
  ({ port }) =>
    Effect.scoped(
      Effect.gen(function* () {
        const compile = generate(yield* root)
        const run = Effect.runPromiseWith(yield* Effect.context<BunServices.BunServices>())
        let files = yield* compile
        const server = yield* Effect.acquireRelease(
          Effect.try({
            try: () =>
              Bun.serve({
                hostname: "127.0.0.1",
                port,
                async fetch(req) {
                  const url = decodeURIComponent(new URL(req.url).pathname)
                  if (url.endsWith("/")) files = await run(compile)
                  return respond(files, url)
                },
                error(error) {
                  return new Response(String(error), { status: 500 })
                },
              }),
            catch: (cause) => new SiteError({ message: String(cause) }),
          }),
          (s) => Effect.promise(() => s.stop(true)),
        )
        yield* Console.log(`Documentation: ${String(server.url)}`)
        return yield* Effect.never
      }),
    ),
)
const cli = Command.make("docs").pipe(Command.withSubcommands([build, dev]))
// Bun owns the filesystem and subprocess services for this CLI.
// oxlint-disable-next-line effecttsgo/strict-effect-provide
BunRuntime.runMain(Command.run(cli, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer)))
