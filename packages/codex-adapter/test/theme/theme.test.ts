import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { makeHost } from "@chatgpt-mod/runtime"
import { tokenNames, tokenProperty } from "@chatgpt-mod/ui"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Exit, Scope } from "effect"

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
  const reports = new Map<string, unknown>()
  const codexAdapter = makeCodexAdapter({
    bridge: undefined,
    windowPanel: null,
    report: (key, value) => {
      reports.set(key, value)
    },
  })
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  // The adapter also renders React (the core toaster): let React settle inside act.
  await act(() => Effect.runPromise(host.load(codexAdapter, { appVersion, settings: {} })))
  return {
    stop: () => act(() => Effect.runPromise(Scope.close(scope, Exit.void))),
    theme: reports.get("theme"),
  }
}

const themeSheet = () =>
  [...document.head.querySelectorAll("style")].find((style) =>
    // The theme profile, not the kit's own default stylesheet (rendered by the core toaster).
    style.textContent.includes("--cgm-text:var("),
  )?.textContent ?? ""

const kitOverrides = () =>
  [...document.head.querySelectorAll("style")].find((style) =>
    style.textContent.includes(".cgm-input.cgm-search { color: inherit; }"),
  )?.textContent ?? ""

test("the adapter maps every kit token onto Codex variables, with the kit default as fallback", async () => {
  const { stop } = await startAdapter("26.1201.41126")
  const css = themeSheet()
  await stop()
  for (const name of tokenNames) expect(css).toContain(`${tokenProperty(name)}:`)
  expect(css).toContain("--cgm-text:var(--color-text, light-dark(")
  expect(css).toContain("--cgm-primary-solid-bg:var(--color-background-primary-solid,")
  expect(css).toContain("--cgm-primary-soft-bg:var(--color-background-accent-soft-alpha,")
  expect(css).toContain("[data-chatgpt-mod-anchor]")
  expect(themeSheet()).toBe("")
})

test.each([
  ["26.1201.41126", false],
  ["26.1209.22210", true],
  ["27.0.1", false],
])(
  "Codex %s shares the historical token mapping and selects its kit rules",
  async (version, overrides) => {
    const { stop, theme } = await startAdapter(version)
    const css = themeSheet()
    const kitCss = kitOverrides()
    await stop()

    expect(css).toContain("--cgm-surface:var(--color-token-main-surface-primary,")
    expect(theme).toMatchObject({
      profile: "26.1201",
      source: "packages/codex-adapter/src/profiles/26-1201/theme.ts",
    })
    expect(theme).toHaveProperty("missing", expect.arrayContaining(["--color-text"]))
    if (overrides) {
      expect(kitCss).toContain(".cgm-search > .cgm-input__control { color: var(--cgm-text); }")
      expect(kitCss).toContain(
        ".cgm-popover.cgm-tooltip { box-shadow: var(--cgm-shadow-tooltip); }",
      )
    } else {
      expect(kitCss).toBe("")
    }
    expect(themeSheet()).toBe("")
    expect(kitOverrides()).toBe("")
  },
)
