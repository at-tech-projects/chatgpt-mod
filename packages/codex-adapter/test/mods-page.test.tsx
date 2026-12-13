import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Schema } from "effect"

// Before React DOM loads: it decides at import time whether "input" events exist.
GlobalRegistrator.register()
const { definePlugin, defineSetting, Settings, settingsSection, Slots } =
  await import("@chatgpt-mod/sdk")
const { act, fireEvent, waitFor } = await import("@testing-library/react")
const { fixture, startCore } = await import("./harness.ts")
const { SEARCH_FROM } = await import("../src/mods-page.tsx")

const settingsPage = await fixture("settings-26.1201.html")
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const names = ["Zèbre", "Alpha", "Éclair", "Bravo", "Delta", "Écho", "Foxtrot", "Golf"]
const mods = names.map((name, index) =>
  definePlugin({
    id: `mod-${index}`,
    name,
    inject: [Slots, Settings],
    config: Schema.Struct({}),
    setup: () => settingsSection([defineSetting(`value-${index}`, Schema.String, name)]),
  }),
)
const rows = () =>
  [...document.querySelectorAll("[data-mod-id] .cgm-mods__name")].map((row) => row.textContent)
const sections = () =>
  [...document.querySelectorAll<HTMLElement>("[data-chatgpt-mod-section]")].map(
    (section) => section.dataset["chatgptModSection"],
  )
const search = () => {
  const field = document.querySelector<HTMLInputElement>('input[type="search"]')
  if (field === null) throw new Error("no search field")
  return field
}
const typeQuery = async (value: string) => {
  act(() => {
    fireEvent.change(search(), { target: { value } })
  })
  await waitFor(() => {
    expect(search().value).toBe(value)
  })
}

test("a long list of mods is sorted, searchable without accents, and Enter opens the match", async () => {
  expect(names.length).toBeGreaterThanOrEqual(SEARCH_FROM)
  document.body.innerHTML = settingsPage
  const { close } = await startCore(mods)
  try {
    act(() => {
      document.querySelector<HTMLButtonElement>("[data-chatgpt-mod-settings-nav] button")?.click()
    })
    await waitFor(() => {
      expect(rows()).toHaveLength(names.length)
    })
    expect(rows()).toEqual(names.toSorted((a, b) => a.localeCompare(b)))
    // Only the core's section is mounted on the list, whatever the number of mods.
    await waitFor(() => {
      expect(sections()).toEqual(["codex-adapter"])
    })

    await typeQuery("ec")
    expect(rows()).toEqual(["Écho", "Éclair"])
    act(() => {
      fireEvent.keyDown(search(), { key: "ArrowDown" })
    })
    expect(document.activeElement?.textContent).toContain("Écho")

    await typeQuery("kilo")
    expect(document.querySelector("[role=status]")?.textContent).toContain("« kilo »")

    await typeQuery("echo")
    act(() => {
      fireEvent.keyDown(search(), { key: "Enter" })
    })
    await waitFor(() => {
      expect(document.querySelector("[data-chatgpt-mod-settings-header] h1")?.textContent).toBe(
        "Écho",
      )
    })
    expect(document.querySelector("#chatgpt-mod-setting-value-5")).not.toBeNull()
    expect(sections()).toEqual(["codex-adapter", "mod-5"])
  } finally {
    await close()
  }
})
