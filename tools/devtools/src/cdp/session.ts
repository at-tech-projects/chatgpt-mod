import { Effect, Schema } from "effect"
import type { Scope } from "effect"
import { HttpClient } from "effect/http"

export class CdpError extends Schema.TaggedError<CdpError, { readonly brand: unique symbol }>()(
  "CdpError",
  { message: Schema.String },
) {}

const Target = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  url: Schema.String,
  title: Schema.String,
  webSocketDebuggerUrl: Schema.optionalKey(Schema.String),
})
export type Target = typeof Target.Type

const Reply = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optionalKey(Schema.Int),
    result: Schema.optionalKey(Schema.Unknown),
    error: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
  }),
)

/** App pages (main and detached windows) exposed on the remote debugging port. */
export const appPages = (port: number) =>
  HttpClient.get(`http://127.0.0.1:${port}/json/list`).pipe(
    Effect.flatMap((response) => response.json),
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Target))),
    Effect.map((targets) =>
      targets.filter((target) => target.type === "page" && target.url.startsWith("app://")),
    ),
    Effect.mapError(
      (error) => new CdpError({ message: `no debugging port on ${port}: ${error.message}` }),
    ),
  )

export interface CdpSession {
  readonly send: (method: string, params?: object) => Effect.Effect<unknown, CdpError>
}

/** Opens a CDP WebSocket for a page; it closes with the scope. */
export const openSession = (target: Target): Effect.Effect<CdpSession, CdpError, Scope.Scope> =>
  Effect.gen(function* () {
    const url = target.webSocketDebuggerUrl
    if (url === undefined)
      return yield* new CdpError({ message: `${target.url} is already attached` })
    const pending = new Map<number, (exit: Effect.Effect<unknown, CdpError>) => void>()
    const socket = yield* Effect.acquireRelease(
      Effect.callback<WebSocket, CdpError>((resume) => {
        const ws = new WebSocket(url)
        ws.addEventListener("open", () => {
          resume(Effect.succeed(ws))
        })
        ws.addEventListener("error", () => {
          resume(Effect.fail(new CdpError({ message: `cannot open ${url}` })))
        })
      }),
      (ws) =>
        Effect.sync(() => {
          ws.close()
        }),
    )
    socket.addEventListener("message", (event: MessageEvent<string>) => {
      const reply = Schema.decodeOption(Reply)(event.data)
      if (reply._tag === "None" || reply.value.id === undefined) return
      const { id, error, result } = reply.value
      pending.get(id)?.(
        error === undefined ? Effect.succeed(result) : Effect.fail(new CdpError(error)),
      )
      pending.delete(id)
    })
    let next = 0
    return {
      send: (method, params = {}) =>
        Effect.callback<unknown, CdpError>((resume) => {
          next += 1
          pending.set(next, resume)
          socket.send(JSON.stringify({ id: next, method, params }))
        }),
    }
  })
