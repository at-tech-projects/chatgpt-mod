import { isObject, method, prop } from "./reflect.ts"

/** React DOM keeps the fiber of each host element under "__reactFiber$<random>". */
export const fiberOf = (element: Element): unknown => {
  const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"))
  return key === undefined ? undefined : prop(element, key)
}

function* ancestors(fiber: unknown) {
  let current = fiber
  for (let depth = 0; isObject(current) && depth < 400; depth += 1) {
    yield current
    current = prop(current, "return")
  }
}

/**
 * The nearest component (function, memo or forwardRef) above an element whose props carry
 * every name in `props`: how a component of the app is found from something it rendered.
 */
export const componentAbove = (element: Element, props: ReadonlyArray<string>): unknown => {
  const match = [...ancestors(fiberOf(element))].slice(0, 13).find((fiber) => {
    const type = prop(fiber, "type")
    const memoized = prop(fiber, "memoizedProps")
    return isObject(type) && isObject(memoized) && props.every((name) => name in memoized)
  })
  return prop(match, "type")
}

const CONTEXT_PROVIDER = 10

/** Context values above an element, nearest first (React 19: the context is its provider). */
export const providersAbove = (element: Element) =>
  [...ancestors(fiberOf(element))]
    .filter((fiber) => prop(fiber, "tag") === CONTEXT_PROVIDER)
    .map((fiber) => ({
      context: prop(fiber, "type"),
      value: prop(prop(fiber, "memoizedProps"), "value"),
    }))

export interface AppRouter {
  readonly navigate: (path: string) => Promise<unknown>
  readonly path: () => string
}

/** The data router of the app (React Router), found in the contexts above an element. */
const routerOf = (value: unknown): AppRouter | undefined => {
  const router = prop(value, "router")
  const navigate = method(router, "navigate")
  return navigate === undefined
    ? undefined
    : {
        navigate: (path: string) => Promise.resolve(navigate(path)),
        path: () => {
          const pathname = prop(prop(prop(router, "state"), "location"), "pathname")
          return typeof pathname === "string" ? pathname : ""
        },
      }
}

// A kit button inside a plugin root can match the selector before any native button.
export const appContext = (doc: Document, selector: string) => {
  for (const element of doc.querySelectorAll(selector)) {
    const providers = providersAbove(element)
    for (const { value } of providers) {
      const router = routerOf(value)
      if (router !== undefined) return { providers, router }
    }
  }
  return null
}
