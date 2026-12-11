/** Untyped object access for app internals (React fibers, bundler modules), without assertions. */
export const isObject = (value: unknown): value is object =>
  (typeof value === "object" && value !== null) || typeof value === "function"

export const prop = (target: unknown, key: string): unknown => {
  if (!isObject(target)) return undefined
  try {
    return Reflect.get(target, key)
  } catch {
    // ES module namespace getters throw before the module has run.
    return undefined
  }
}

/** A method of `target` bound to it, or undefined. */
export const method = (target: unknown, key: string) => {
  const found = prop(target, key)
  return typeof found === "function"
    ? (...args: ReadonlyArray<unknown>): unknown => Reflect.apply(found, target, args)
    : undefined
}

export const keysOf = (target: unknown): ReadonlyArray<string> =>
  isObject(target) ? Object.keys(target) : []
