import type { AppServerError, Support } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"
import type { Scope } from "effect"

import { Incoming, OutgoingRequest } from "./protocol.ts"

/** Renderer side of the chatgpt-mod preload bridge, built by the loader (docs/adr/0010). */
export interface CoreBridge {
  readonly invoke: (channel: string, payload: unknown) => Promise<unknown>
  readonly on: (channel: string, listener: (payload: unknown) => void) => () => void
  readonly intercept: (channel: string, interceptor: (payload: unknown) => unknown) => () => void
  readonly channels: {
    readonly settingsWrite: string
    readonly settingsChanged: string
    readonly windowOpen: string
  }
}

type Listener = (method: string, payload: unknown) => void
/** Rewrites request params; may return a Promise. */
export type Interceptor = (params: unknown) => unknown

/** A request from the server to the page, before the app sees it. */
interface HeldRequest {
  readonly id: string | number
  readonly method: string
  readonly params?: unknown
}

/**
 * Decides on a server request before the app: undefined lets it through now; a Promise holds it
 * until it settles: true = answered by the core (the app never sees it), false = given to the app.
 */
export type Gate = (request: HeldRequest) => Promise<boolean> | undefined

/** App-server traffic of one window: observation of both directions, requests, interception. */
export interface Traffic {
  /** Server notifications (method, params). */
  readonly notifications: (listener: Listener) => Effect.Effect<void, never, Scope.Scope>
  /** Requests from the server to the page (approvals, user input). */
  readonly serverRequests: (listener: Listener) => Effect.Effect<void, never, Scope.Scope>
  /** Requests the app sends (method, params), as sent by the app. */
  readonly sent: (listener: Listener) => Effect.Effect<void, never, Scope.Scope>
  /** Results of the requests the app sent (method, result). */
  readonly results: (listener: Listener) => Effect.Effect<void, never, Scope.Scope>
  readonly request: (method: string, params: unknown) => Effect.Effect<unknown, AppServerError>
  readonly intercept: (
    method: string,
    interceptor: Interceptor,
  ) => Effect.Effect<Support, never, Scope.Scope>
  /** Installs the gate of server requests (one per window) until the scope closes. */
  readonly gate: (gate: Gate) => Effect.Effect<void, never, Scope.Scope>
  /** Answers a server request in the app's place. */
  readonly respond: (
    id: string | number,
    threadId: string,
    result: unknown,
  ) => Effect.Effect<void, AppServerError>
}

export const decodeIncoming = Schema.decodeUnknownOption(Incoming)
export const decodeOutgoing = Schema.decodeUnknownOption(OutgoingRequest)

export const listenerSet = () => {
  const set = new Set<Listener>()
  const add = (listener: Listener) =>
    Effect.acquireRelease(
      Effect.sync(() => set.add(listener)),
      () => Effect.sync(() => set.delete(listener)),
    ).pipe(Effect.asVoid)
  const notify = (method: string, payload: unknown) => {
    for (const listener of set) {
      try {
        listener(method, payload)
      } catch (error) {
        Effect.runFork(Effect.logWarning(`[chatgpt-mod] listener of ${method} failed`, error))
      }
    }
  }
  return { add, notify }
}

/** Runs interceptors one after the other; a failing one is skipped and logged. */
export const pipeline = (
  method: string,
  chain: ReadonlyArray<Interceptor>,
  params: unknown,
): Promise<unknown> =>
  chain.reduce<Promise<unknown>>(
    (previous, interceptor) =>
      previous.then(async (current) => {
        try {
          return await Promise.resolve(interceptor(current))
        } catch (error) {
          Effect.runFork(Effect.logWarning(`[chatgpt-mod] interceptor of ${method} failed`, error))
          return current
        }
      }),
    Promise.resolve(params),
  )
