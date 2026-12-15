import { Effect, Result, Schema } from "effect"

import type { ModelRequest } from "./request.ts"

/** Options de `waitFor`. `since` ignore les requêtes d'indice inférieur. */
export interface WaitOptions {
  readonly timeoutMs?: number
  readonly since?: number
}

/**
 * Échec d'attente d'une requête, par délai dépassé, fermeture du serveur ou prédicat qui lève une
 * erreur. Dans ce dernier cas, `cause` porte l'erreur du prédicat.
 */
export class ScriptedModelError extends Schema.TaggedError<
  ScriptedModelError,
  { readonly brand: unique symbol }
>()("ScriptedModelError", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Defect()),
}) {}

type Match = (request: ModelRequest) => Result.Result<boolean, ScriptedModelError>

interface Waiter {
  readonly matches: Match
  readonly resume: (effect: Effect.Effect<ModelRequest, ScriptedModelError>) => void
}

const failure = (message: string) => Effect.fail(new ScriptedModelError({ message }))

// The predicate is test code run by the request handler: its error must not reach the reply.
const guard =
  (predicate: (request: ModelRequest) => boolean): Match =>
  (request) =>
    Result.try({
      try: () => predicate(request),
      catch: (cause) =>
        new ScriptedModelError({
          message: `The waitFor predicate failed: ${String(cause)}`,
          cause,
        }),
    })

// Undefined while the request does not match. A predicate error ends the wait with that error.
const outcome = (matches: Match, request: ModelRequest) => {
  const verdict = matches(request)
  if (Result.isFailure(verdict)) return Effect.fail(verdict.failure)
  return verdict.success ? Effect.succeed(request) : undefined
}

/** Requests received in order, with waits on past or future ones. */
export const makeJournal = () => {
  const recorded: ModelRequest[] = []
  const waiters = new Set<Waiter>()
  const record = (request: ModelRequest) => {
    recorded.push(request)
    for (const waiter of waiters) {
      const settled = outcome(waiter.matches, request)
      if (settled === undefined) continue
      waiters.delete(waiter)
      waiter.resume(settled)
    }
  }
  const waitFor = (
    predicate: (request: ModelRequest) => boolean,
    { timeoutMs = 10_000, since = 0 }: WaitOptions = {},
  ) =>
    Effect.runPromise(
      Effect.callback<ModelRequest, ScriptedModelError>((resume) => {
        const matches = guard(predicate)
        for (const request of recorded.slice(since)) {
          const settled = outcome(matches, request)
          if (settled === undefined) continue
          resume(settled)
          return
        }
        // record() pushes before it checks, so the new request sits at length - 1.
        const waiter: Waiter = {
          matches: (request) =>
            recorded.length > since ? matches(request) : Result.succeed(false),
          resume,
        }
        waiters.add(waiter)
        return Effect.sync(() => waiters.delete(waiter))
      }).pipe(
        Effect.timeoutOrElse({
          duration: `${timeoutMs} millis`,
          orElse: () => failure(`No matching model request within ${timeoutMs} ms`),
        }),
      ),
    )
  const abort = () => {
    for (const waiter of waiters) waiter.resume(failure("The scripted model was closed"))
    waiters.clear()
  }
  return { record, requests: (): ReadonlyArray<ModelRequest> => [...recorded], waitFor, abort }
}
