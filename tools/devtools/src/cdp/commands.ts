import { Effect, FileSystem, Schema } from "effect"

import { appPages, CdpError, openSession } from "./session.ts"

const Evaluation = Schema.Struct({
  result: Schema.Struct({ value: Schema.optionalKey(Schema.Unknown) }),
  exceptionDetails: Schema.optionalKey(
    Schema.Struct({
      text: Schema.String,
      exception: Schema.optionalKey(
        Schema.Struct({ description: Schema.optionalKey(Schema.String) }),
      ),
    }),
  ),
})

const Screenshot = Schema.Struct({ data: Schema.String })

/** The main window (index.html) first: detached windows are app:// pages too. */
const firstPage = (port: number) =>
  appPages(port).pipe(
    Effect.map((pages) =>
      pages.toSorted(
        (a, b) => Number(b.url.includes("/index.html")) - Number(a.url.includes("/index.html")),
      ),
    ),
    Effect.flatMap(([page]) =>
      page === undefined
        ? Effect.fail(new CdpError({ message: "no app:// page found" }))
        : Effect.succeed(page),
    ),
  )

const decode = <A>(schema: Schema.ConstraintDecoder<A>, value: unknown) =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError((error) => new CdpError({ message: error.message })),
  )

/** Evaluates an expression in the main app page and returns its JSON value. */
export const evaluate = (port: number, expression: string) =>
  Effect.gen(function* () {
    const session = yield* openSession(yield* firstPage(port))
    const reply = yield* decode(
      Evaluation,
      yield* session.send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      }),
    )
    if (reply.exceptionDetails !== undefined) {
      const details = reply.exceptionDetails
      return yield* new CdpError({ message: details.exception?.description ?? details.text })
    }
    return reply.result.value
  }).pipe(Effect.scoped)

/** Saves a PNG capture of the main app page. */
export const screenshot = (port: number, file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const session = yield* openSession(yield* firstPage(port))
    const shot = yield* decode(
      Screenshot,
      yield* session.send("Page.captureScreenshot", { format: "png" }),
    )
    yield* fs.writeFile(
      file,
      Uint8Array.from(atob(shot.data), (char) => char.codePointAt(0) ?? 0),
    )
    return file
  }).pipe(Effect.scoped)

/** Reloads every app page; the loader re-injects the host and plugins from disk. */
export const reloadPages = (port: number) =>
  Effect.gen(function* () {
    const pages = yield* appPages(port)
    for (const page of pages) {
      const session = yield* openSession(page)
      yield* session.send("Page.reload", { ignoreCache: true })
    }
    return pages.map((page) => page.url)
  }).pipe(Effect.scoped)
