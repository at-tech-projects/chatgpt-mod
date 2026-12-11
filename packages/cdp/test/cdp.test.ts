import { expect, test } from "bun:test"

import { evaluate } from "@chatgpt-mod/cdp"
import { Effect, Exit, Schema } from "effect"
import { FetchHttpClient } from "effect/http"

const Request = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.Int,
    params: Schema.Struct({ expression: Schema.optionalKey(Schema.String) }),
  }),
)

/** A fake debugging endpoint: a detached window listed first, then the main window. */
const fakeBrowser = () => {
  const connected: Array<string> = []
  const server = Bun.serve<{ readonly page: string }>({
    port: 0,
    fetch: (request, self) => {
      const url = new URL(request.url)
      if (url.pathname === "/json/list") {
        const ws = (page: string) => `ws://127.0.0.1:${self.port}/devtools/page/${page}`
        return Response.json([
          {
            id: "2",
            type: "page",
            title: "d",
            url: "app://-/detached-window.html",
            webSocketDebuggerUrl: ws("detached"),
          },
          { id: "3", type: "service_worker", title: "s", url: "app://-/sw.js" },
          {
            id: "1",
            type: "page",
            title: "m",
            url: "app://-/index.html",
            webSocketDebuggerUrl: ws("main"),
          },
        ])
      }
      const page = url.pathname.split("/").at(-1) ?? ""
      return self.upgrade(request, { data: { page } })
        ? undefined
        : new Response("no", { status: 400 })
    },
    websocket: {
      open: (socket) => {
        connected.push(socket.data.page)
      },
      message: (socket, raw) => {
        const request = Schema.decodeSync(Request)(String(raw))
        const expression = request.params.expression ?? ""
        const result = expression.startsWith("throw")
          ? {
              result: {},
              exceptionDetails: { text: "Uncaught", exception: { description: "Error: boom" } },
            }
          : { result: { value: { page: socket.data.page, expression } } }
        socket.send(JSON.stringify({ id: request.id, result }))
      },
    },
  })
  return { port: server.port ?? 0, connected, stop: () => server.stop(true) }
}

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromiseExit(effect)

test("evaluates in the main window and reports page exceptions as errors", async () => {
  const browser = fakeBrowser()
  try {
    const value = await run(
      evaluate(browser.port, "1 + 1").pipe(Effect.provide(FetchHttpClient.layer)),
    )
    expect(value).toEqual(Exit.succeed({ page: "main", expression: "1 + 1" }))
    const failed = await run(
      evaluate(browser.port, "throw 1").pipe(Effect.provide(FetchHttpClient.layer)),
    )
    expect(Exit.isFailure(failed) && String(failed.cause)).toContain("Error: boom")
    expect(browser.connected).toEqual(["main", "main"])
  } finally {
    await browser.stop()
  }
})

test("a closed debugging port is a typed error", async () => {
  const browser = fakeBrowser()
  const port = browser.port
  await browser.stop()
  const exit = await run(evaluate(port, "1").pipe(Effect.provide(FetchHttpClient.layer)))
  expect(Exit.isFailure(exit) && String(exit.cause)).toContain(`no debugging port on ${port}`)
})
