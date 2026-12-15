import { Effect, Option } from "effect"

import { makeJournal, type WaitOptions } from "./journal.ts"
import { errorResponse, type ModelReply, render, reply } from "./reply.ts"
import { type ModelRequest, parseRequest } from "./request.ts"

/** The test's function that chooses the reply to each request. */
export type Respond = (request: ModelRequest) => ModelReply | Promise<ModelReply>

/** A started server. `url` ends with `/v1`, like an OpenAI API base. */
export interface ScriptedModel {
  readonly url: string
  /** The valid requests received, in order of arrival. */
  readonly requests: () => ReadonlyArray<ModelRequest>
  /**
   * The first request, past or future, that satisfies the predicate. Fails with
   * `ScriptedModelError` after `timeoutMs` (10 seconds by default), on close, or when the predicate
   * throws. That error affects neither the reply sent nor the other waits.
   */
  readonly waitFor: (
    predicate: (request: ModelRequest) => boolean,
    options?: WaitOptions,
  ) => Promise<ModelRequest>
  /**
   * Rejects the waits and stops the server. The connections still open, including the
   * `reply.hold()` streams, are reset.
   */
  readonly close: () => Promise<void>
}

const choose = async (respond: Respond, request: ModelRequest) => {
  try {
    return await respond(request)
  } catch (cause) {
    return reply.reject(500, `Scripted model rule failed: ${String(cause)}`)
  }
}

// A reply the server cannot send, such as an invalid status, gets the same JSON error.
const build = async (chosen: ModelReply) => {
  try {
    return await render(chosen)
  } catch (cause) {
    return errorResponse(500, `Scripted model reply failed: ${String(cause)}`, "server_error")
  }
}

/**
 * Starts a Responses API server on `127.0.0.1`, on a free port. Only `POST /v1/responses` answers
 * (404 otherwise). A WebSocket request gets 426 so that Codex falls back to HTTP. An invalid body
 * gets 400 and is not recorded. A rule that throws, or a reply that cannot be sent, produces a
 * JSON 500 that names the cause.
 */
export const startScriptedModel = (respond: Respond): ScriptedModel => {
  const journal = makeJournal()
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      // The built-in provider tries WebSockets first. 426 makes it use HTTP at once.
      if (request.headers.get("upgrade") === "websocket") return new Response(null, { status: 426 })
      if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/responses")
        return new Response(null, { status: 404 })
      const parsed = parseRequest(await request.text())
      if (Option.isNone(parsed))
        return errorResponse(400, "Invalid Responses request body", "invalid_request_error")
      journal.record(parsed.value)
      return build(await choose(respond, parsed.value))
    },
  })
  let closing: Promise<void> | undefined
  const close = () => {
    closing ??= (async () => {
      journal.abort()
      await server.stop(true)
    })()
    return closing
  }
  return {
    url: `http://127.0.0.1:${server.port}/v1`,
    requests: journal.requests,
    waitFor: journal.waitFor,
    close,
  }
}

/** Effect version of `startScriptedModel`, closed with the scope. */
export const scriptedModel = (respond: Respond) =>
  Effect.acquireRelease(
    Effect.sync(() => startScriptedModel(respond)),
    (model) => Effect.promise(model.close),
  )
