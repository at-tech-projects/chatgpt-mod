import { Effect } from "effect"
import type { Scope } from "effect"

/** Adds a <style> element owned by the core until the scope closes. */
export const addStyle = (doc: Document, css: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const style = doc.createElement("style")
      style.dataset["chatgptMod"] = "core"
      style.textContent = css
      doc.head.append(style)
      return style
    }),
    (style) =>
      Effect.sync(() => {
        style.remove()
      }),
  )

/** Notifies subscribers once per animation frame after the DOM tree (or a watched attribute) changed. */
export interface DomWatcher {
  readonly subscribe: (listener: () => void) => Effect.Effect<void, never, Scope.Scope>
}

export const watchDom = (doc: Document, attributes: ReadonlyArray<string> = []) =>
  Effect.gen(function* () {
    const listeners = new Set<() => void>()
    const view = doc.defaultView
    let frame: number | undefined
    const flush = () => {
      frame = undefined
      for (const listener of listeners) listener()
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const observer = new MutationObserver(() => {
          if (frame === undefined && view !== null) frame = view.requestAnimationFrame(flush)
        })
        observer.observe(doc.documentElement, {
          childList: true,
          subtree: true,
          ...(attributes.length === 0 ? {} : { attributeFilter: [...attributes] }),
        })
        return observer
      }),
      (observer) =>
        Effect.sync(() => {
          observer.disconnect()
          if (frame !== undefined) view?.cancelAnimationFrame(frame)
        }),
    )
    const watcher: DomWatcher = {
      subscribe: (listener) =>
        Effect.acquireRelease(
          Effect.sync(() => listeners.add(listener)),
          () => Effect.sync(() => listeners.delete(listener)),
        ),
    }
    return watcher
  })
