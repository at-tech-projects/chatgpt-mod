import { Cause, Context, Effect, Queue } from "effect"
import type { Scope } from "effect"
import { useEffect, useRef } from "react"

import { useService } from "./react-services.tsx"
import { useScoped } from "./scoped.ts"

/** A typed event name. Codex events live in `Conversation`; plugins can define their own. */
export interface EventType<A> {
  readonly id: string
  /** Type-level only: the payload type. */
  readonly _A?: (payload: A) => void
}

export const defineEvent = <A>(id: string): EventType<A> => ({ id })

/** Typed publish/subscribe shared by the core and every plugin (Cordis' ctx.on / ctx.emit). */
export class Events extends Context.Service<
  Events,
  {
    /** Calls `listener` for each emitted payload until the scope closes. */
    readonly listen: <A>(
      event: EventType<A>,
      listener: (payload: A) => void,
    ) => Effect.Effect<void, never, Scope.Scope>
    readonly emit: <A>(event: EventType<A>, payload: A) => Effect.Effect<void>
  }
>()("@chatgpt-mod/sdk/Events") {}

type Listener = (payload: unknown) => void

/**
 * In-memory bus used by the core and the test kit. Listeners run in subscription order; a
 * throwing listener is logged and does not stop the others.
 */
export const makeEventBus = (): Events["Service"] => {
  const listeners = new Map<string, Set<Listener>>()
  return {
    listen: (event, listener) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          // Payloads are typed by the EventType both sides share.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const erased = listener as Listener
          const set = listeners.get(event.id) ?? new Set<Listener>()
          listeners.set(event.id, set)
          set.add(erased)
          return erased
        }),
        (erased) => Effect.sync(() => listeners.get(event.id)?.delete(erased)),
      ).pipe(Effect.asVoid),
    emit: (event, payload) =>
      Effect.forEach([...(listeners.get(event.id) ?? [])], (listener) =>
        Effect.try(() => {
          listener(payload)
        }).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning(`[chatgpt-mod] listener of ${event.id} failed`, Cause.pretty(cause)),
          ),
        ),
      ).pipe(Effect.asVoid),
  }
}

/**
 * Runs `handler` for each event until the plugin stops. Handlers run one at a time in the
 * plugin's context and may return an Effect; a failing handler is logged and skipped.
 */
export function on<A, E, R>(
  event: EventType<A>,
  handler: (payload: A) => Effect.Effect<unknown, E, R>,
): Effect.Effect<void, never, Events | Scope.Scope | R>
export function on<A>(
  event: EventType<A>,
  handler: (payload: A) => void,
): Effect.Effect<void, never, Events | Scope.Scope>
export function on<A, E, R>(
  event: EventType<A>,
  handler: (payload: A) => Effect.Effect<unknown, E, R> | void,
): Effect.Effect<void, never, Events | Scope.Scope | R> {
  return Effect.gen(function* () {
    const events = yield* Events
    const queue = yield* Queue.unbounded<A>()
    yield* events.listen(event, (payload) => {
      Queue.offerUnsafe(queue, payload)
    })
    yield* Queue.take(queue).pipe(
      Effect.flatMap((payload) => {
        const result = handler(payload)
        return Effect.isEffect(result) ? Effect.asVoid(result) : Effect.void
      }),
      Effect.catchCause((cause) =>
        Effect.logWarning(`[chatgpt-mod] handler of ${event.id} failed`, Cause.pretty(cause)),
      ),
      Effect.forever,
      Effect.forkScoped,
    )
  })
}

/** Emits a (plugin-defined) event to every listener. */
export const emit = <A>(event: EventType<A>, payload: A) =>
  Effect.gen(function* () {
    const events = yield* Events
    yield* events.emit(event, payload)
  })

/** Calls the latest `handler` for each event while the component is mounted. */
export const useEvent = <A>(event: EventType<A>, handler: (payload: A) => void) => {
  const events = useService(Events)
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useScoped(
    () =>
      events.listen(event, (payload) => {
        latest.current(payload)
      }),
    [events, event],
  )
}
