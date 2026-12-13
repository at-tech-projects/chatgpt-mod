import { expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { watchDom } from "../../src/page/dom.ts"

test("hidden windows keep following DOM changes without frames and stop on scope close", async () => {
  GlobalRegistrator.register()
  try {
    Object.defineProperty(document, "hidden", { value: true, configurable: true })
    let frames = 0
    window.requestAnimationFrame = () => {
      frames += 1
      return 1
    }
    const seen: string[] = []
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const watcher = yield* watchDom(document)
          yield* watcher.subscribe(() => {
            seen.push(document.body.textContent)
          })
          document.body.textContent = "initial"
          document.body.textContent = "changed"
          yield* Effect.sleep("110 millis")
          expect(seen).toEqual(["changed"])
          expect(frames).toBe(0)
          document.body.textContent = "pending"
          yield* Effect.sleep("10 millis")
        }),
      ),
    )
    document.dispatchEvent(new Event("visibilitychange"))
    await Bun.sleep(75)
    expect(seen).toEqual(["changed"])
  } finally {
    await GlobalRegistrator.unregister()
  }
})
