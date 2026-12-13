import { Effect } from "effect"

import { isObject, method, prop } from "./reflect.ts"

/** Live view of the app bundler's module cache (module id → exports). */
export interface ModuleCache {
  readonly ids: () => ReadonlyArray<string>
  readonly exports: (id: string) => unknown
}

const cacheView = (cache: object): ModuleCache => ({
  ids: () => Object.keys(cache),
  exports: (id) => prop(prop(cache, id), "exports"),
})

/**
 * The module cache of the app's bundler runtime: one of the page's module scripts exports the
 * runtime's require function (`runtimeExport`), whose `c` property is the cache. Importing a
 * module the page already loaded returns the same instance and runs nothing.
 */
export const loadModuleCache = (doc: Document, runtimeExport: string) =>
  Effect.gen(function* () {
    const scripts = doc.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')
    for (const script of scripts) {
      // oxlint-disable-next-line workspace/isolation -- Read the app’s already loaded runtime script (ADR 0016).
      const loaded = yield* Effect.tryPromise((): Promise<unknown> => import(script.src)).pipe(
        Effect.orElseSucceed((): unknown => null),
      )
      const cache = prop(prop(loaded, runtimeExport), "c")
      if (isObject(cache)) return cacheView(cache)
    }
    return null
  })

/** The app's own React, React DOM client and flushSync, recognised by their shape. */
export interface CodexReact {
  readonly version: string
  readonly element: (
    type: unknown,
    props: Readonly<Record<string, unknown>> | null,
    ...children: ReadonlyArray<unknown>
  ) => unknown
  readonly createRoot: (container: Element) => {
    readonly render: (element: unknown) => void
    readonly unmount: () => void
  }
  readonly flushSync: (run: () => void) => void
  /** Calls one of the app's React hooks (only inside a component rendered by the app's React). */
  readonly hook: (name: "useRef" | "useLayoutEffect", ...args: ReadonlyArray<unknown>) => unknown
  readonly modules: ModuleCache
}

const find = (modules: ModuleCache, accepts: (exports: unknown) => boolean) =>
  modules
    .ids()
    .map((id) => modules.exports(id))
    .find(accepts)

const has = (target: unknown, ...names: ReadonlyArray<string>) =>
  names.every((name) => typeof prop(target, name) === "function")

const rootOf = (client: unknown, container: Element) => {
  const root = method(client, "createRoot")?.(container)
  return {
    render: (element: unknown) => {
      method(root, "render")?.(element)
    },
    unmount: () => {
      method(root, "unmount")?.()
    },
  }
}

/** React of the app, or the reason it was not found. */
export const findCodexReact = (modules: ModuleCache): CodexReact | string => {
  const react = find(modules, (e) => has(e, "createElement", "useState"))
  const client = find(modules, (e) => has(e, "createRoot"))
  const dom = find(modules, (e) => has(e, "flushSync", "createPortal"))
  if (react === undefined || client === undefined || dom === undefined) {
    return `React not found in ${modules.ids().length} modules`
  }
  const createElement = method(react, "createElement")
  const flushSync = method(dom, "flushSync")
  if (createElement === undefined || flushSync === undefined) return "React has no createElement"
  const version = prop(react, "version")
  return {
    version: typeof version === "string" ? version : "unknown",
    element: (type, props, ...children) => createElement(type, props, ...children),
    createRoot: (container) => rootOf(client, container),
    flushSync: (run) => {
      flushSync(run)
    },
    hook: (name, ...args) => method(react, name)?.(...args),
    modules,
  }
}
