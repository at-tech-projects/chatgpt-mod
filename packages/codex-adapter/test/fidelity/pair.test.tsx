import { afterAll, expect, test } from "bun:test"

import { tokenProperty } from "@chatgpt-mod/ui"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

// Before React DOM loads: it decides at import time whether "input" events exist.
GlobalRegistrator.register()
const { locateSurfaces } = await import("@chatgpt-mod/codex-adapter")
const { act } = await import("@testing-library/react")
const { colorReader } = await import("../../src/fidelity/color.ts")
const { measurePair } = await import("../../src/fidelity/pair.ts")
const { selectProfile } = await import("../../src/profiles.ts")
const { installTheme } = await import("../../src/theme/index.ts")

afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("a kit sample takes the theme of the reference's subtree and is no plugin surface", async () => {
  // The sidebar overrides Codex variables in its subtree: the sample must resolve the same.
  document.body.innerHTML = '<nav style="--color-text: rgb(1, 2, 3)"><p id="reference"></p></nav>'
  const reference = document.querySelector("#reference")
  if (reference === null) throw new Error("Missing reference")
  const { profile } = selectProfile("26.1209.22210")
  const seen: Array<{ readonly text: string; readonly located: number }> = []
  const measure = Effect.gen(function* () {
    yield* installTheme(document, profile.theme)
    yield* measurePair(reference, <span>Kit</span>, [], colorReader(document), (host) => {
      const text = getComputedStyle(host).getPropertyValue(tokenProperty("text"))
      seen.push({ text, located: locateSurfaces(document, "anchor:fidelity").length })
    })
  })
  await act(() => Effect.runPromise(Effect.scoped(measure)))
  expect(seen).toEqual([{ text: "rgb(1, 2, 3)", located: 0 }])
})
