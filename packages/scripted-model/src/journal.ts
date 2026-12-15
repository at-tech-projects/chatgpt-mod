import { Effect, Schema } from "effect"

import type { ModelRequest } from "./request.ts"

/** Options de `waitFor`. `since` ignore les requêtes d'indice inférieur. */
export interface WaitOptions {
  readonly timeoutMs?: number
  readonly since?: number
}

/** Échec d'attente d'une requête, par délai dépassé ou fermeture du serveur. */
export class ScriptedModelError extends Schema.TaggedError<
  ScriptedModelError,
  { readonly brand: unique symbol }
>()("ScriptedModelError", { message: Schema.String }) {}

interface Waiter {
  readonly accepts: (request: ModelRequest) => boolean
  readonly resume: (effect: Effect.Effect<ModelRequest, ScriptedModelError>) => void
}

const failure = (message: string) => Effect.fail(new ScriptedModelError({ message }))

/** Requests received in order, with waits on past or future ones. */
export const makeJournal = () => {
  const recorded: ModelRequest[] = []
  const waiters = new Set<Waiter>()
  const record = (request: ModelRequest) => {
    recorded.push(request)
    for (const waiter of waiters) {
      if (!waiter.accepts(request)) continue
      waiters.delete(waiter)
      waiter.resume(Effect.succeed(request))
    }
  }
  const waitFor = (
    predicate: (request: ModelRequest) => boolean,
    { timeoutMs = 10_000, since = 0 }: WaitOptions = {},
  ) =>
    Effect.runPromise(
      Effect.callback<ModelRequest, ScriptedModelError>((resume) => {
        const found = recorded.slice(since).find(predicate)
        if (found !== undefined) {
          resume(Effect.succeed(found))
          return
        }
        // record() pushes before it checks, so the new request sits at length - 1.
        const waiter: Waiter = {
          accepts: (request) => recorded.length > since && predicate(request),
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
