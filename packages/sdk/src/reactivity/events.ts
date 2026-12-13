import { Cause, Context, Effect, Queue } from "effect"
import type { Scope } from "effect"
import { useEffect, useRef } from "react"

import { useService } from "../react/react-services.tsx"
import { useScoped } from "../react/scoped.ts"

/** A typed event name. Codex events live in `Conversation`; plugins can define their own. */
export interface EventType<A> {
  readonly id: string
  /** Chat events are filtered by `on` and `useEvent` (see EventFilter). */
  readonly chat?: true
  /** Type-level only: the payload type. */
  readonly _A?: (payload: A) => void
}

export const defineEvent = <A>(id: string): EventType<A> => ({ id })

/** Who started a turn: the user in a chat, or the app for itself (titles, subagents…). */
export type TurnOrigin = "user" | "auxiliary"

/** Fields the core puts on every chat event. */
export interface ChatScoped {
  readonly chatId: string | null
  readonly origin: TurnOrigin
  /** The event is about the chat shown in this window when it happened. */
  readonly active: boolean
}

/**
 * Which chat events reach a handler. Default: turns started by the user, in every chat
 * (docs/adr/0019-chat-courant-et-filtrage-des-evenements.md).
 */
export interface EventFilter {
  /** "active": only the chat shown in this window. Default "all". */
  readonly scope?: "active" | "all"
  /** Also deliver auxiliary turns (automatic titles, subagents). Default false. */
  readonly auxiliary?: boolean
}

/** Filter options are only accepted for chat events. */
export type FilterFor<A> = A extends ChatScoped ? EventFilter : never

/** An event about a chat, filtered by default to user turns (core and test kit only). */
export const defineChatEvent = <A extends ChatScoped>(id: string): EventType<A> => ({
  id,
  chat: true,
})

const isChatScoped = (payload: unknown): payload is ChatScoped =>
  typeof payload === "object" && payload !== null && "origin" in payload && "active" in payload

/** Filter options as given by a plugin (typed per event by FilterFor). */
const readFilter = (value: unknown): EventFilter =>
  typeof value === "object" && value !== null
    ? {
        scope: Reflect.get(value, "scope") === "active" ? "active" : "all",
        auxiliary: Reflect.get(value, "auxiliary") === true,
      }
    : {}

/** True when `payload` passes `filter` (always true for plugin events). */
const accepts = <A>(event: EventType<A>, payload: A, filter: unknown) => {
  const { scope, auxiliary } = readFilter(filter)
  if (event.chat !== true || !isChatScoped(payload)) return true
  if (payload.origin === "auxiliary" && auxiliary !== true) return false
  return scope !== "active" || payload.active
}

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
  filter?: FilterFor<A>,
): Effect.Effect<void, never, Events | Scope.Scope | R>
export function on<A>(
  event: EventType<A>,
  handler: (payload: A) => void,
  filter?: FilterFor<A>,
): Effect.Effect<void, never, Events | Scope.Scope>
export function on<A, E, R>(
  event: EventType<A>,
  handler: (payload: A) => Effect.Effect<unknown, E, R> | void,
  filter?: unknown,
): Effect.Effect<void, never, Events | Scope.Scope | R> {
  return Effect.gen(function* () {
    const events = yield* Events
    const queue = yield* Queue.unbounded<A>()
    yield* events.listen(event, (payload) => {
      if (accepts(event, payload, filter)) Queue.offerUnsafe(queue, payload)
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
export const useEvent = <A>(
  event: EventType<A>,
  handler: (payload: A) => void,
  filter?: FilterFor<A>,
) => {
  const events = useService(Events)
  const latest = useRef(handler)
  const { scope, auxiliary } = readFilter(filter)
  useEffect(() => {
    latest.current = handler
  })
  useScoped(
    () =>
      events.listen(event, (payload) => {
        if (accepts(event, payload, { scope, auxiliary })) {
          latest.current(payload)
        }
      }),
    [events, event, scope, auxiliary],
  )
}
