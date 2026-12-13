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

/** Coalesce DOM mutations, including when Chromium suspends animation frames. */
export interface DomWatcher {
  readonly subscribe: (listener: () => void) => Effect.Effect<void, never, Scope.Scope>
}

export const watchDom = (doc: Document, attributes: ReadonlyArray<string> = []) =>
  Effect.gen(function* () {
    const listeners = new Set<() => void>()
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const view = doc.defaultView
        let cancel: (() => void) | undefined
        const flush = () => {
          cancel?.()
          cancel = undefined
          for (const listener of listeners) listener()
        }
        const observer = new MutationObserver(() => {
          if (cancel !== undefined || view === null) return
          if (doc.hidden) {
            const timer = view.setTimeout(flush, 50)
            cancel = () => {
              view.clearTimeout(timer)
            }
          } else {
            const frame = view.requestAnimationFrame(flush)
            cancel = () => {
              view.cancelAnimationFrame(frame)
            }
          }
        })
        doc.addEventListener("visibilitychange", flush)
        observer.observe(doc.documentElement, {
          childList: true,
          subtree: true,
          ...(attributes.length === 0 ? {} : { attributeFilter: [...attributes] }),
        })
        return () => {
          observer.disconnect()
          doc.removeEventListener("visibilitychange", flush)
          cancel?.()
        }
      }),
      (dispose) => Effect.sync(dispose),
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
