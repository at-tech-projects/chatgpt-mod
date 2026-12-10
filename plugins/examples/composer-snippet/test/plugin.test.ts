import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-composer-snippet"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("the toolbar button inserts its snippet into the draft", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  act(() => {
    core.composer.draft.set("Explique. ")
  })
  const button = core.anchor("composer.toolbar")?.querySelector("button")
  expect(button?.title).toBe("10 caractères")
  await act(async () => {
    button?.click()
    await Promise.resolve()
  })
  expect(core.composer.draft.get()).toBe("Explique. Réponds en une phrase. ")
  await close()
})
