import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { makeHost } from "@chatgpt-mod/runtime"
import { tokenNames, tokenProperty } from "@chatgpt-mod/ui"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Exit, Scope } from "effect"

const codexAdapter = makeCodexAdapter({ bridge: undefined, windowPanel: null })
beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const startAdapter = async (appVersion: string) => {
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  // The adapter also renders React (the core toaster): let React settle inside act.
  await act(() => Effect.runPromise(host.load(codexAdapter, { appVersion, settings: {} })))
  return () => act(() => Effect.runPromise(Scope.close(scope, Exit.void)))
}

const themeSheet = () =>
  [...document.head.querySelectorAll("style")].find((style) =>
    // The theme profile, not the kit's own default stylesheet (rendered by the core toaster).
    style.textContent.includes("--cgm-text:var("),
  )?.textContent ?? ""

test("the adapter maps every kit token onto Codex variables, with the kit default as fallback", async () => {
  const stop = await startAdapter("26.1201.41126")
  const css = themeSheet()
  for (const name of tokenNames) expect(css).toContain(`${tokenProperty(name)}:`)
  expect(css).toContain("--cgm-text:var(--color-text, light-dark(")
  expect(css).toContain("--cgm-primary-solid-bg:var(--color-background-primary-solid,")
  expect(css).toContain("--cgm-primary-soft-bg:var(--color-background-accent-soft-alpha,")
  expect(css).toContain("[data-chatgpt-mod-anchor]")
  await stop()
  expect(themeSheet()).toBe("")
})

test("an unknown Codex build still gets the newest theme profile", async () => {
  const stop = await startAdapter("27.0.1")
  expect(themeSheet()).toContain("--cgm-surface:var(--color-token-main-surface-primary,")
  await stop()
})
