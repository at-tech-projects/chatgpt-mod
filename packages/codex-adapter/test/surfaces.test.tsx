import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  Anchors,
  ConversationState,
  definePlugin,
  type MessageActionProps,
  mount,
  Settings,
  settingsSection,
  defineSetting,
  Slots,
  useConversation,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, waitFor } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { fakeBridge, fixture, startCore } from "./harness.ts"

let codex = ""
let settingsPage = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  codex = await fixture("codex-26.1201.html")
  settingsPage = await fixture("settings-26.1201.html")
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const Project = ({ projectId }: { readonly projectId: string }) => <i>{`badge ${projectId}`}</i>
const Message = ({ messageId, role, chatId }: MessageActionProps) => (
  <i>{`${role} ${messageId} ${chatId ?? "-"}`}</i>
)
const Title = () => {
  const { chatId } = useConversation()
  return <i>{`chat ${chatId ?? "none"}`}</i>
}
const Tool = () => <i>tool</i>

const mounter = definePlugin({
  id: "mounter",
  inject: [Slots, ConversationState],
  config: Schema.Struct({}),
  setup: () =>
    Effect.all([
      mount(Anchors.Sidebar.ProjectRow, Project),
      mount(Anchors.Message.Actions, Message),
      mount(Anchors.Window.TitleBar, Title),
      mount(Anchors.Composer.Toolbar, Tool),
    ]),
})

const text = (selector: string) => document.querySelector(selector)?.textContent
/** What chatgpt-mod mounted in `selector`, and whether it comes last. */
const mounted = (selector: string) => {
  const host = document.querySelector(`${selector} > [data-chatgpt-mod-anchor]`)
  return host === null ? null : host.textContent
}

test("anchors with props render once per project row and per message, with their ids", async () => {
  document.body.innerHTML = codex
  const { statuses, close } = await startCore([mounter])
  expect(statuses.map((status) => status.state)).toEqual(["active", "active"])
  try {
    expect(mounted("#alpha-label")).toBe("badge p-alpha")
    expect(mounted("#beta-label")).toBe("badge p-beta")
    expect(mounted("#assistant-actions")).toBe("assistant msg-1 chat-1")
    expect(mounted("#user-actions")).toBe("user user-msg-1 -")
    expect(mounted("#titlebar-controls")).toBe("chat chat-1")
    expect(
      document.querySelector("#titlebar-controls > :first-child[data-chatgpt-mod-anchor]") !== null,
    ).toBe(true)
    expect(mounted("#composer-leading")).toBe("tool")
  } finally {
    await close()
  }
  expect(document.querySelector("[data-chatgpt-mod-anchor]")).toBeNull()
})

test("an instance disappears with its row and the chat on screen follows the sidebar", async () => {
  document.body.innerHTML = codex
  const { close } = await startCore([mounter])
  act(() => {
    document
      .querySelector('[data-app-action-sidebar-project-id="p-beta"]')
      ?.closest("[data-sidebar-project-container-id]")
      ?.remove()
    const first = document.querySelector<HTMLElement>(
      '[data-app-action-sidebar-thread-id="local:chat-1"]',
    )
    if (first !== null) first.dataset["appActionSidebarThreadActive"] = "false"
    const second = document.querySelector<HTMLElement>(
      '[data-app-action-sidebar-thread-id="local:chat-2"]',
    )
    if (second !== null) second.dataset["appActionSidebarThreadActive"] = "true"
  })
  try {
    await waitFor(() => {
      expect(
        document.querySelectorAll('[data-chatgpt-mod-anchor="sidebar.project-row"]'),
      ).toHaveLength(1)
      expect(mounted("#titlebar-controls")).toBe("chat chat-2")
    })
  } finally {
    await close()
  }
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
const pageTitle = () => text("[data-chatgpt-mod-settings-header] h1")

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
    // One mod: no search field until the list gets long (mods-page.test.tsx).
    expect(document.querySelector('input[type="search"]')).toBeNull()
    expect(document.querySelector("#native-content[data-chatgpt-mod-replaced]") !== null).toBe(true)
    expect(document.querySelector('[aria-label="Compte"]')?.hasAttribute("aria-current")).toBe(
      false,
    )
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
    expect(document.querySelector("#native-content[data-chatgpt-mod-replaced]") !== null).toBe(
      false,
    )
    expect(document.querySelector('[aria-label="Compte"]')?.getAttribute("aria-current")).toBe(
      "page",
    )
  } finally {
    await close()
  }
  expect(modsButton()).toBeNull()
})
