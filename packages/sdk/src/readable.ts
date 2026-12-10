import { useSyncExternalStore } from "react"

/** A value that changes over time; the core keeps it current, plugins read it. */
export interface Readable<A> {
  readonly get: () => A
  /** Calls `listener` after every change; returns the unsubscribe function. */
  readonly subscribe: (listener: () => void) => () => void
}

/** A Readable that the core (or a test) can set. */
export interface Writable<A> extends Readable<A> {
  readonly set: (value: A) => void
}

export const writable = <A>(initial: A): Writable<A> => {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return
      value = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** Current value of a Readable in a React component, re-rendering on change. */
export const useReadable = <A>(readable: Readable<A>) =>
  useSyncExternalStore(readable.subscribe, readable.get, readable.get)

/** Data the core loads asynchronously, or cannot provide on this Codex build. */
export type Loadable<A> =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: A }
  | { readonly status: "unsupported"; readonly reason: string }
