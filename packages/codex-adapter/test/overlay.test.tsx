import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { makeHost } from "@chatgpt-mod/runtime"
import { Anchors, definePlugin, mount, Slots } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Exit, Schema, Scope } from "effect"

const codexAdapter = makeCodexAdapter({ bridge: undefined, windowPanel: null })
beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const Panel = () => <dialog aria-label="panel" />

const overlayPlugin = definePlugin({
  id: "overlay-user",
  inject: [Slots],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.App.Overlay, Panel),
})

const frame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })

test("the overlay host stays where it is when the app appends to the body", async () => {
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  await act(() =>
    Effect.runPromise(
      Effect.forEach([codexAdapter, overlayPlugin], (plugin) =>
        host.load(
          plugin,
          plugin === codexAdapter ? { appVersion: "26.1201.41126", settings: {} } : {},
        ),
      ),
    ),
  )
  const overlay = document.querySelector("[data-chatgpt-mod-anchor='app.overlay']")
  const portal = document.createElement("div")
  document.body.append(portal)
  await act(frame)
  await act(frame)
  expect(overlay?.nextElementSibling).toBe(portal)
  expect(overlay?.querySelector("dialog")).not.toBeNull()
  await act(() => Effect.runPromise(Scope.close(scope, Exit.void)))
})
