import { Effect, FileSystem, Schema } from "effect"

import { CdpError, type CdpSession, openSession, pageTargets } from "./session.ts"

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

const decode = <A>(schema: Schema.ConstraintDecoder<A>, value: unknown) =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError((error) => new CdpError({ message: error.message })),
  )

/** App pages (main and detached windows) of a patched copy. */
const appPages = (port: number) =>
  pageTargets(port).pipe(
    Effect.map((targets) => targets.filter((target) => target.url.startsWith("app://"))),
  )

/**
 * Main window first: plain index.html, then other index.html windows (Dot windows carry an
 * `initialRoute` query), then detached windows.
 */
const mainRank = (url: string) =>
  url.endsWith("/index.html") ? 2 : Number(url.includes("/index.html"))

const mainAppPage = (port: number) =>
  appPages(port).pipe(
    Effect.map((pages) => pages.toSorted((a, b) => mainRank(b.url) - mainRank(a.url))),
    Effect.flatMap(([page]) =>
      page === undefined
        ? Effect.fail(new CdpError({ message: "no app:// page found" }))
        : Effect.succeed(page),
    ),
  )

/** Evaluates an expression (awaiting promises) in a session and returns its JSON value. */
export const evaluateOn = (session: CdpSession, expression: string) =>
  Effect.gen(function* () {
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
  })

/** Evaluates an expression in the main app page and returns its JSON value. */
export const evaluate = (port: number, expression: string) =>
  Effect.gen(function* () {
    const session = yield* openSession(yield* mainAppPage(port))
    return yield* evaluateOn(session, expression)
  }).pipe(Effect.scoped)

/** PNG bytes of the page (Page.captureScreenshot parameters: clip, captureBeyondViewport…). */
export const captureScreenshot = (session: CdpSession, params: object = {}) =>
  Effect.gen(function* () {
    const shot = yield* decode(
      Screenshot,
      yield* session.send("Page.captureScreenshot", { format: "png", ...params }),
    )
    return Uint8Array.from(atob(shot.data), (char) => char.codePointAt(0) ?? 0)
  })

/** Saves a PNG capture of the main app page. */
export const screenshot = (port: number, file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const session = yield* openSession(yield* mainAppPage(port))
    yield* fs.writeFile(file, yield* captureScreenshot(session))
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
