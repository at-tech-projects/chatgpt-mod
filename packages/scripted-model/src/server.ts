import { Effect, Option } from "effect"

import { makeJournal, type WaitOptions } from "./journal.ts"
import {
  errorResponse,
  type HeldStreams,
  type ModelReply,
  releaseHeld,
  render,
  reply,
} from "./reply.ts"
import { type ModelRequest, parseRequest } from "./request.ts"

/** Fonction du test qui choisit la réponse à chaque requête. */
export type Respond = (request: ModelRequest) => ModelReply | Promise<ModelReply>

/** Le serveur n'écoute que sur la boucle locale IPv4. */
interface ScriptedModelOptions {
  readonly hostname?: "127.0.0.1"
}

/** Serveur démarré. `url` se termine par `/v1`, comme une base d'API OpenAI. */
export interface ScriptedModel {
  readonly url: string
  /** Requêtes valides reçues, dans l'ordre d'arrivée. */
  readonly requests: () => ReadonlyArray<ModelRequest>
  /**
   * Première requête, passée ou à venir, qui satisfait le prédicat. Échoue avec
   * `ScriptedModelError` après `timeoutMs` (10 secondes par défaut), à la fermeture, ou quand le
   * prédicat lève une erreur. Cette erreur ne touche ni la réponse envoyée ni les autres attentes.
   */
  readonly waitFor: (
    predicate: (request: ModelRequest) => boolean,
    options?: WaitOptions,
  ) => Promise<ModelRequest>
  /** Ferme les flux retenus, rejette les attentes et arrête le serveur. */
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
const build = async (chosen: ModelReply, held: HeldStreams) => {
  try {
    return await render(chosen, held)
  } catch (cause) {
    return errorResponse(500, `Scripted model reply failed: ${String(cause)}`, "server_error")
  }
}

/**
 * Démarre un serveur de l'API Responses sur `127.0.0.1`, port libre. Seul `POST /v1/responses`
 * répond (404 sinon). Une demande WebSocket reçoit 426 pour que Codex passe à HTTP. Un corps
 * invalide reçoit 400 et n'est pas enregistré. Une règle qui lève une erreur, ou une réponse
 * impossible à envoyer, produit un 500 JSON qui nomme la cause.
 */
export const startScriptedModel = (
  respond: Respond,
  options: ScriptedModelOptions = {},
): ScriptedModel => {
  const journal = makeJournal()
  const held: HeldStreams = new Set()
  const server = Bun.serve({
    hostname: options.hostname ?? "127.0.0.1",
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
      return build(await choose(respond, parsed.value), held)
    },
  })
  let closing: Promise<void> | undefined
  const close = () => {
    closing ??= (async () => {
      releaseHeld(held)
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

/** Version Effect de `startScriptedModel`, fermée avec la portée. */
export const scriptedModel = (respond: Respond, options?: ScriptedModelOptions) =>
  Effect.acquireRelease(
    Effect.sync(() => startScriptedModel(respond, options)),
    (model) => Effect.promise(model.close),
  )
