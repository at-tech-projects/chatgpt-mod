import { Array as Arr, Effect, Option, Result, Schema } from "effect"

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
const closedFailure = () => failure("The scripted model was closed")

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

// None while the request does not match. A predicate error ends the wait with that error.
const outcome = (
  matches: Match,
  request: ModelRequest,
): Option.Option<Effect.Effect<ModelRequest, ScriptedModelError>> => {
  const verdict = matches(request)
  if (Result.isFailure(verdict)) return Option.some(Effect.fail(verdict.failure))
  return verdict.success ? Option.some(Effect.succeed(request)) : Option.none()
}

// The first past request from `since` that settles the wait, as in outcome.
const fromHistory = (recorded: ReadonlyArray<ModelRequest>, since: number, matches: Match) =>
  Arr.findFirst(recorded.slice(since), (request) => outcome(matches, request))

/** Requests received in order, with waits on past or future ones. */
export const makeJournal = () => {
  const recorded: ModelRequest[] = []
  const waiters = new Set<Waiter>()
  let closed = false
  const record = (request: ModelRequest) => {
    recorded.push(request)
    for (const waiter of waiters) {
      const settled = outcome(waiter.matches, request)
      if (Option.isNone(settled)) continue
      waiters.delete(waiter)
      waiter.resume(settled.value)
    }
  }
  const waitFor = (
    predicate: (request: ModelRequest) => boolean,
    { timeoutMs = 10_000, since = 0 }: WaitOptions = {},
  ) =>
    Effect.runPromise(
      Effect.callback<ModelRequest, ScriptedModelError>((resume) => {
        const matches = guard(predicate)
        const past = fromHistory(recorded, since, matches)
        if (Option.isSome(past) || closed) {
          resume(Option.getOrElse(past, closedFailure))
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
    closed = true
    for (const waiter of waiters) waiter.resume(closedFailure())
    waiters.clear()
  }
  return { record, requests: (): ReadonlyArray<ModelRequest> => [...recorded], waitFor, abort }
}
