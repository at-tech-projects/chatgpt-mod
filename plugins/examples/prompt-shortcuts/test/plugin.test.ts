import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { expandShortcuts, plugin } from "@chatgpt-mod/plugin-example-prompt-shortcuts"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("::date in a sent prompt becomes today's date; other prompts are unchanged", async () => {
  expect(expandShortcuts("du ::date au ::date", "2026-12-11")).toBe("du 2026-12-11 au 2026-12-11")
  const core = testCore()
  const { close } = await core.start(plugin)
  expect(await core.composer.submit("Bonjour")).toBe("Bonjour")
  expect(await core.composer.submit("Rapport du ::date")).toMatch(/^Rapport du \d{4}-\d{2}-\d{2}$/u)
  await close()
  expect(await core.composer.submit("::date")).toBe("::date")
})
