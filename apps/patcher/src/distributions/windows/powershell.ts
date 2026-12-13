const isList = <A>(value: A | ReadonlyArray<A>): value is ReadonlyArray<A> => Array.isArray(value)

/** ConvertTo-Json prints one object for a single result and an array for several. */
export const toRows = <A>(decoded: A | ReadonlyArray<A>): ReadonlyArray<A> =>
  isList(decoded) ? decoded : [decoded]
