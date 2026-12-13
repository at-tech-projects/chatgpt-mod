import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Schema } from "effect"

// Before React DOM loads: it decides at import time whether "input" events exist.
GlobalRegistrator.register()
const { definePlugin, defineSetting, Settings, settingsSection, Slots } =
  await import("@chatgpt-mod/sdk")
const { act, fireEvent, waitFor } = await import("@testing-library/react")
const { fakeBridge, fixture, startCore } = await import("../harness.ts")
const { SEARCH_FROM } = await import("../../src/mods-settings/page.tsx")

const settingsPage = await fixture("settings-26.1201.html")
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const nativeContent = () => document.querySelector<HTMLElement>("#native-content")
const nativeContentReplaced = (): boolean => {
  const node = nativeContent()
  if (node === null) throw new Error("native content is missing")
  return node.dataset["chatgptModReplaced"] !== undefined
}
const selectedNativeEntry = () => document.querySelector('[aria-label="Compte"]')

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

test("a long list of mods is sorted, searchable without accents, and closing the detail restores native settings", async () => {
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
    expect(nativeContentReplaced()).toBe(true)
    expect(selectedNativeEntry()?.hasAttribute("aria-current")).toBe(false)
  } finally {
    await close()
  }
  expect(nativeContentReplaced()).toBe(false)
  expect(selectedNativeEntry()?.getAttribute("aria-current")).toBe("page")
  expect(document.querySelector("[data-chatgpt-mod-settings-page]")).toBeNull()
})

const Greeting = defineSetting("greeting", Schema.String, "Bonjour", { label: "Salutation" })
const Enabled = defineSetting("enabled", Schema.Boolean, true, { label: "Activé" })
const withSettings = definePlugin({
  id: "with-settings",
  name: "With settings",
  inject: [Slots, Settings],
  config: Schema.Struct({}),
  setup: () => settingsSection([Greeting, Enabled]),
})

const modsButton = () =>
  document.querySelector<HTMLButtonElement>("[data-chatgpt-mod-settings-nav] button")
const modRow = (id: string) => document.querySelector<HTMLButtonElement>(`[data-mod-id="${id}"]`)
const pageTitle = () => document.querySelector("[data-chatgpt-mod-settings-header] h1")?.textContent

test("the Mods page lists plugins and mounts a plugin's settings only on its page", async () => {
  document.body.innerHTML = settingsPage
  const { bridge, invoked, emit } = fakeBridge()
  const { close } = await startCore([withSettings], {
    bridge,
    settings: { "with-settings": { greeting: '"Salut"' } },
  })
  try {
    expect(modsButton()?.className).toBe("sidebar-item")
    act(() => {
      modsButton()?.click()
    })
    await waitFor(() => {
      expect(modRow("with-settings")?.textContent).toContain("With settings")
      expect(document.querySelector("#chatgpt-mod-setting-autoApprove")).not.toBeNull()
    })
    // The list shows the core's own section with the global auto-approval switch, and no
    // plugin component until its page opens.
    expect(
      document
        .querySelector(
          '[data-chatgpt-mod-section="codex-adapter"] #chatgpt-mod-setting-autoApprove',
        )
        ?.getAttribute("aria-checked"),
    ).toBe("true")
    expect(document.querySelector("#chatgpt-mod-setting-greeting")).toBeNull()
    expect(pageTitle()).toBe("Mods")
    // One mod: no search field until the list gets long.
    expect(document.querySelector('input[type="search"]')).toBeNull()
    expect(nativeContentReplaced()).toBe(true)
    expect(selectedNativeEntry()?.hasAttribute("aria-current")).toBe(false)
    act(() => {
      modRow("with-settings")?.click()
    })
    await waitFor(() => {
      expect(document.querySelector("#chatgpt-mod-setting-greeting")).not.toBeNull()
    })
    expect(pageTitle()).toBe("With settings")
    expect(modRow("with-settings")).toBeNull()
    expect(
      document.querySelector<HTMLElement>("[data-chatgpt-mod-settings-page]")?.dataset["view"],
    ).toBe("detail")
    const field = document.querySelector<HTMLInputElement>("#chatgpt-mod-setting-greeting")
    expect(field?.value).toBe("Salut")
    act(() => {
      document.querySelector<HTMLButtonElement>("#chatgpt-mod-setting-enabled")?.click()
    })
    await waitFor(() => {
      expect(
        document.querySelector("#chatgpt-mod-setting-enabled")?.getAttribute("aria-checked"),
      ).toBe("false")
    })
    expect(invoked).toEqual([
      { channel: "w", payload: { plugin: "with-settings", key: "enabled", json: "false" } },
    ])
    act(() => {
      emit("c", { plugin: "with-settings", key: "greeting", json: '"Hello"' })
    })
    await waitFor(() => {
      expect(document.querySelector<HTMLInputElement>("#chatgpt-mod-setting-greeting")?.value).toBe(
        "Hello",
      )
    })
    act(() => {
      document.querySelector<HTMLButtonElement>('[aria-label="Retour aux mods"]')?.click()
    })
    await waitFor(() => {
      expect(document.querySelector("#chatgpt-mod-setting-greeting")).toBeNull()
    })
    expect(pageTitle()).toBe("Mods")
    expect(document.activeElement).toBe(modRow("with-settings"))
    act(() => {
      document.querySelector<HTMLButtonElement>('[aria-label="Général"]')?.click()
    })
    await waitFor(() => {
      expect(document.querySelector("[data-chatgpt-mod-settings-page]")).toBeNull()
    })
    expect(nativeContentReplaced()).toBe(false)
    expect(selectedNativeEntry()?.getAttribute("aria-current")).toBe("page")
  } finally {
    await close()
  }
  expect(modsButton()).toBeNull()
})
