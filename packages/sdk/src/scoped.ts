import { Effect, Exit, Scope } from "effect"
import { type DependencyList, useEffect } from "react"

/** Runs a scoped effect while the component is mounted (or until `deps` change). */
export const useScoped = (
  make: () => Effect.Effect<unknown, never, Scope.Scope> | null,
  deps: DependencyList,
) => {
  useEffect(() => {
    const effect = make()
    if (effect === null) return
    const scope = Scope.makeUnsafe()
    Effect.runFork(Scope.provide(effect, scope))
    return () => {
      Effect.runFork(Scope.close(scope, Exit.void))
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- deps are supplied by the caller
  }, deps)
}
