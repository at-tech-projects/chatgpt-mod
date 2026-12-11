import { Effect } from "effect"
import type { Scope } from "effect"

/**
 * Calls the app page makes to its main process over Cap'n Web RPC on MessagePorts (Codex
 * 26.1201: `sendMessage`, `startConversation`, `sendRequest`…). On the wire a call is
 * ["push", ["pipeline", importId, [method], args]] and array literals are wrapped in another
 * array; this module decodes args to plain JSON for listeners and interceptors and encodes
 * rewritten args back. RPC references and other special values are carried through untouched.
 */
export type CallListener = (method: string, args: ReadonlyArray<unknown>) => void
/** Calls the main process makes into the page (callbacks the page exported), wire args. */
export type IncomingListener = (args: ReadonlyArray<unknown>) => void
/** Returns rewritten args (plain JSON), or the same args to leave the call untouched. */
export type CallInterceptor = (
  args: ReadonlyArray<unknown>,
) => ReadonlyArray<unknown> | Promise<ReadonlyArray<unknown>>

interface Call {
  readonly method: string
  readonly importId: unknown
  readonly args: ReadonlyArray<unknown>
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** A wire value that is not plain JSON (RPC reference, date, bytes…), kept as is. */
class Opaque {
  readonly wire: unknown
  constructor(wire: unknown) {
    this.wire = wire
  }
}

/**
 * Decodes a wire value to plain JSON: escaped arrays are unwrapped and ["undefined"] becomes
 * undefined; any other special form stays opaque and is written back unchanged.
 */
const decodeWire = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    const inner: unknown = value[0]
    if (value.length === 1 && Array.isArray(inner)) return inner.map(decodeWire)
    if (value.length === 1 && inner === "undefined") return undefined
    return new Opaque(value)
  }
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, decodeWire(entry)]))
  }
  return value
}

const encodeWire = (value: unknown): unknown => {
  if (value instanceof Opaque) return value.wire
  if (value === undefined) return ["undefined"]
  if (Array.isArray(value)) return [value.map(encodeWire)]
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, encodeWire(entry)]))
  }
  return value
}

/** The call carried by a posted message, if it is an RPC call. */
const readCall = (message: unknown): Call | undefined => {
  if (!Array.isArray(message) || message[0] !== "push") return undefined
  const expression: unknown = message[1]
  if (!Array.isArray(expression) || expression[0] !== "pipeline") return undefined
  const path: unknown = expression[2]
  const args: unknown = expression[3]
  const method: unknown = Array.isArray(path) && path.length === 1 ? path[0] : undefined
  if (typeof method !== "string" || !Array.isArray(args)) return undefined
  return { method, importId: expression[1], args }
}

const writeCall = (call: Call, args: ReadonlyArray<unknown>) => [
  "push",
  ["pipeline", call.importId, [call.method], args.map(encodeWire)],
]

export interface RpcCalls {
  readonly listen: (listener: CallListener) => Effect.Effect<void, never, Scope.Scope>
  /** Calls received on the ports the page uses (state pushed by the main process). */
  readonly incoming: (listener: IncomingListener) => Effect.Effect<void, never, Scope.Scope>
  readonly intercept: (
    method: string,
    interceptor: CallInterceptor,
  ) => Effect.Effect<void, never, Scope.Scope>
}

/** Runs interceptors one after the other; a failing one is skipped and logged. */
const runChain = (chain: ReadonlyArray<CallInterceptor>, args: ReadonlyArray<unknown>) =>
  chain.reduce<Promise<ReadonlyArray<unknown>>>(
    (previous, interceptor) =>
      previous.then(async (current) => {
        try {
          return await interceptor(current)
        } catch (error) {
          Effect.runFork(Effect.logWarning("[chatgpt-mod] RPC interceptor failed", error))
          return current
        }
      }),
    Promise.resolve(args),
  )

/** Wire args of a call received from the other end (["push", ["pipeline", id, path, args]]). */
const readIncoming = (message: unknown): ReadonlyArray<unknown> | undefined => {
  if (!Array.isArray(message) || message[0] !== "push") return undefined
  const expression: unknown = message[1]
  if (!Array.isArray(expression) || expression[0] !== "pipeline") return undefined
  const args: unknown = expression[3]
  return Array.isArray(args) ? args : undefined
}

/** Observes what arrives on each port the page posts on (once per port). */
const makeWatch = (incoming: ReadonlySet<IncomingListener>) => {
  const watched = new WeakSet<object>()
  const receive = (event: Event) => {
    if (incoming.size === 0) return
    const data: unknown = Reflect.get(event, "data")
    const args = readIncoming(data)
    if (args === undefined) return
    for (const listener of incoming) {
      try {
        listener(args)
      } catch (error) {
        Effect.runFork(Effect.logWarning("[chatgpt-mod] RPC listener failed", error))
      }
    }
  }
  return (port: object) => {
    if (watched.has(port)) return
    watched.add(port)
    const add: unknown = Reflect.get(port, "addEventListener")
    if (typeof add === "function") Reflect.apply(add, port, ["message", receive])
  }
}

interface Held {
  readonly message: unknown
  readonly rest: ReadonlyArray<unknown>
}

/** The wrapping postMessage: observes calls, rewrites intercepted ones, keeps the order. */
const makePost = (
  original: (port: object, args: ReadonlyArray<unknown>) => void,
  listeners: ReadonlySet<CallListener>,
  chains: ReadonlyMap<string, ReadonlyArray<CallInterceptor>>,
  watch: (port: object) => void,
) => {
  const held = new WeakMap<object, Array<Held>>()
  const post = (port: object, message: unknown, rest: ReadonlyArray<unknown>): void => {
    watch(port)
    const queue = held.get(port)
    if (queue !== undefined) {
      queue.push({ message, rest })
      return
    }
    const call = readCall(message)
    const chain = call === undefined ? [] : (chains.get(call.method) ?? [])
    if (call !== undefined) {
      const args = call.args.map(decodeWire)
      for (const listener of listeners) listener(call.method, args)
      if (chain.length > 0) {
        const waiting: Array<Held> = []
        held.set(port, waiting)
        void runChain(chain, args).then((rewritten) => {
          held.delete(port)
          original(port, [rewritten === args ? message : writeCall(call, rewritten), ...rest])
          for (const next of waiting) post(port, next.message, next.rest)
          return null
        })
        return
      }
    }
    original(port, [message, ...rest])
  }
  return post
}

const registry = <K, V>(map: Map<K, ReadonlyArray<V>>, key: K, value: V) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      map.set(key, [...(map.get(key) ?? []), value])
    }),
    () =>
      Effect.sync(() => {
        map.set(
          key,
          (map.get(key) ?? []).filter((entry) => entry !== value),
        )
      }),
  )

/**
 * Wraps `postMessage` of the page's message ports until the scope closes. A call with an
 * interceptor holds the later messages of its port until the rewritten call is posted, so the
 * RPC session sees every message in its original order.
 */
export const makeRpcCalls = (proto: object) =>
  Effect.gen(function* () {
    const listeners = new Set<CallListener>()
    const incoming = new Set<IncomingListener>()
    const chains = new Map<string, ReadonlyArray<CallInterceptor>>()
    const found: unknown = Reflect.get(proto, "postMessage")
    const original = (port: object, args: ReadonlyArray<unknown>) => {
      if (typeof found === "function") Reflect.apply(found, port, args)
    }
    const post = makePost(original, listeners, chains, makeWatch(incoming))
    function wrapped(this: object, message: unknown, ...rest: ReadonlyArray<unknown>) {
      post(this, message, rest)
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => Reflect.set(proto, "postMessage", wrapped)),
      () =>
        Effect.sync(() => {
          if (Reflect.get(proto, "postMessage") === wrapped)
            Reflect.set(proto, "postMessage", found)
        }),
    )
    const rpc: RpcCalls = {
      listen: (listener) =>
        Effect.acquireRelease(
          Effect.sync(() => listeners.add(listener)),
          () => Effect.sync(() => listeners.delete(listener)),
        ).pipe(Effect.asVoid),
      incoming: (listener) =>
        Effect.acquireRelease(
          Effect.sync(() => incoming.add(listener)),
          () => Effect.sync(() => incoming.delete(listener)),
        ).pipe(Effect.asVoid),
      intercept: (method, interceptor) => registry(chains, method, interceptor).pipe(Effect.asVoid),
    }
    return rpc
  })
