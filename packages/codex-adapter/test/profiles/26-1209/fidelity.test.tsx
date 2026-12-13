import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

GlobalRegistrator.register()
const { act, cleanup, render } = await import("@testing-library/react")
const { colorReader } = await import("../../../src/fidelity/color.ts")
const { firstVisible, measurePair } = await import("../../../src/fidelity/pair.ts")
const { SAMPLES } = await import("../../../src/fidelity/samples.tsx")
const { selectProfile } = await import("../../../src/profiles.ts")
const { installTheme } = await import("../../../src/theme/index.ts")

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const version = "26.1209.22210"

test.each([
  ["rgb(223, 223, 223)", "rgb(220, 223, 229)"],
  ["rgb(26, 28, 31)", "rgb(24, 28, 35)"],
])(
  "only the exact build inherits %s on the search wrapper and drops the tooltip ring",
  (color, text) => {
    const host = document.createElement("div")
    host.style.color = color
    host.style.setProperty("--cgm-text", text)
    host.style.setProperty("--cgm-shadow-tooltip", "0 8px 18px #0f172a33")
    host.style.setProperty("--cgm-tooltip-border", "rgba(255, 255, 255, 0.05)")
    document.body.append(host)
    render(
      <>
        {SAMPLES.search()}
        {SAMPLES.tooltip()}
      </>,
      { container: host },
    )
    const styles = (selector: string) => {
      const node = host.querySelector(selector)
      if (!node) throw new Error(`Missing ${selector}`)
      return getComputedStyle(node)
    }
    // Happy DOM skips explicit inherit declarations when calculating the cascade.
    const read = () => ({
      field: [...document.styleSheets]
        .flatMap((sheet) => Array.from(sheet.cssRules))
        .find(
          (rule): rule is CSSStyleRule =>
            rule instanceof CSSStyleRule && rule.selectorText === ".cgm-input.cgm-search",
        )?.style.color,
      input: styles(".cgm-input__control").color,
      shadow: styles(".cgm-tooltip").boxShadow,
    })
    const themed = (build: string) => {
      const { profile } = selectProfile(build)
      return Effect.runSync(
        Effect.scoped(Effect.andThen(installTheme(document, profile.theme), Effect.sync(read))),
      )
    }
    const original = read()
    expect(original.shadow).toContain("0.5px")
    expect(themed(version)).toEqual({
      field: "inherit",
      input: text,
      shadow: "0 8px 18px #0f172a33",
    })
    expect(read()).toEqual(original)
    expect(themed("26.1201.41126")).toEqual(original)
    expect(themed("26.1209.22211")).toEqual(original)
  },
)

const reference = (appVersion: string, id: string) => {
  const { profile } = selectProfile(appVersion)
  const ref = profile.fidelity.references.find((entry) => entry.id === id)
  if (ref === undefined) throw new Error(`Missing reference ${id}`)
  return ref
}

test.each(["false", "true"])("a panel with only aria-checked=%s has a matching sample", (state) => {
  const ref = reference(version, "switch")
  expect(ref.matchChecked).toBe(true)
  document.body.innerHTML = `
    <div data-settings-panel>
      <button role="switch" disabled aria-checked="${String(state !== "true")}"></button>
      <button role="switch" aria-checked="mixed"></button>
      <button role="switch"></button>
      <button role="switch" aria-checked="${state}"><span></span></button>
    </div>`
  const native = firstVisible(document, ref.codex)
  if (!native) throw new Error("Missing switch")
  expect(native.getAttribute("aria-checked")).toBe(state)
  const sample = render(SAMPLES.switch(native.getAttribute("aria-checked") === "true"))
  expect(sample.getByRole("switch", { name: "Toggle", checked: state === "true" })).toBeDefined()
  native.remove()
  expect(firstVisible(document, ref.codex)).toBeUndefined()
})

test("the 26.1201 switch keeps its original reference and checked sample", () => {
  const old = reference("26.1201.41126", "switch")
  expect(old.matchChecked).toBeUndefined()
  document.body.innerHTML = '<div data-settings-panel><button role="switch"></button></div>'
  expect(firstVisible(document, old.codex)).toBeDefined()
  expect(reference(version, "switch").parts).toEqual(old.parts)
  const sample = render(SAMPLES[old.sample]())
  expect(sample.getByRole("switch", { name: "Toggle", checked: true })).toBeDefined()
})

test.each(["rgba(226, 226, 226, 0.1)", "rgba(29, 29, 29, 0.1)"])(
  "the measured track %s matches when off and still fails when on",
  async (background) => {
    const ref = reference(version, "switch")
    document.body.innerHTML = `
      <div data-settings-panel style="--cgm-switch-track:${background};--cgm-switch-track-checked:rgb(2, 133, 255);--cgm-radius-full:9999px">
        <button role="switch" aria-checked="false">
          <span style="background:${background};width:32px;height:20px;border-radius:9999px"></span>
        </button>
      </div>`
    const native = firstVisible(document, ref.codex)
    if (!native) throw new Error("Missing switch")
    const read = colorReader(document)
    const measure = () => {
      const sample = SAMPLES.switch(native.getAttribute("aria-checked") === "true")
      return act(() => Effect.runPromise(measurePair(native, sample, ref.parts, read)))
    }
    expect((await measure()).status).toBe("match")
    native.setAttribute("aria-checked", "true")
    const result = await measure()
    expect(result.status).toBe("drift")
    expect(result.parts[0]?.differences).toContainEqual({
      property: "background",
      codex: background,
      kit: "rgb(2, 133, 255)",
    })
  },
)
