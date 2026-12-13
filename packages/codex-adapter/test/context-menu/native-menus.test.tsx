import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  ContextMenu,
  contextMenu,
  definePlugin,
  type MenuTarget,
  type Support,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, waitFor } from "@testing-library/react"
import { Effect, Schema } from "effect"

import { fakeBridge, fixture, startCore } from "../harness.ts"

let codex = ""
let menu = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  codex = await fixture("26-1201/codex.html")
  menu = await fixture("26-1201/menu.html")
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
  Reflect.deleteProperty(window, "electronBridge")
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const describe = (target: MenuTarget) => {
  switch (target.kind) {
    case "chat":
      return `chat ${target.chatId} ${target.title ?? "-"}`
    case "project":
      return `project ${target.projectId}`
    case "message":
      return `${target.role} ${target.messageId} ${target.chatId ?? "-"}: ${target.text}`
    case "link":
      return `link ${target.url}`
    case "composer":
      return `composer ${target.draft}`
    case "selection":
      return `selection ${target.text}`
  }
}

/** One entry for every kind of target, recording what was chosen and what add() answered. */
const recorder = () => {
  const chosen: Array<string> = []
  const support: Array<Support> = []
  const plugin = definePlugin({
    id: "menus",
    inject: [ContextMenu],
    config: Schema.Struct({}),
    setup: () =>
      Effect.forEach([["chat", "project"], ["message"], ["link"], ["composer"]] as const, (kinds) =>
        contextMenu
          .add({
            target: kinds,
            label: ({ target }) => describe(target),
            icon: "pin",
            onSelect: ({ target }) => {
              chosen.push(describe(target))
            },
          })
          .pipe(Effect.tap((result) => Effect.sync(() => support.push(result)))),
      ),
  })
  return { plugin, chosen, support }
}

const rightClick = (element: Element | null) => {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })
  element?.dispatchEvent(event)
  return event
}

const section = () => document.querySelector("[data-chatgpt-mod-menu-section]")

/** Native menu items as the core hands them over (to the page or to the main process). */
const Items = Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String }))
const readItems = Schema.decodeUnknownSync(Items)
const readPrepared = Schema.decodeUnknownSync(Schema.Struct({ items: Items }))

const nextFrame = async () => {
  await new Promise((resolve) => {
    requestAnimationFrame(resolve)
  })
  await act(() => Promise.resolve())
}

test("a page-rendered menu opened on a chat row gets a Mods section styled like the page", async () => {
  document.body.innerHTML = codex
  const { plugin, chosen } = recorder()
  const { close } = await startCore([plugin])
  try {
    rightClick(document.querySelector('[data-app-action-sidebar-thread-id="local:chat-1"] button'))
    document.body.insertAdjacentHTML("beforeend", menu)
    // The section host is inserted before React renders its entries: wait for the content.
    await waitFor(() => {
      expect(section()?.textContent).toBe("Modschat chat-1 Fix login")
    })
    const content = document.querySelector("[data-radix-menu-content]")
    const entries = [...(section()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    expect(entries.map((entry) => entry.className)).toEqual(["menu-item"])
    expect(section()?.querySelector(".menu-icon-slot .menu-icon")).not.toBeNull()
    expect(section()?.querySelector('[role="separator"]')?.className).toBe("menu-separator")
    const escapes: Array<string> = []
    content?.addEventListener("keydown", (event) => {
      if (event instanceof KeyboardEvent) escapes.push(event.key)
    })
    await act(async () => {
      entries[0]?.click()
      await Promise.resolve()
    })
    expect(chosen).toEqual(["chat chat-1 Fix login"])
    expect(escapes).toEqual(["Escape"])
  } finally {
    await close()
  }
})

test("menus opened without a right click, and submenus, are left alone", async () => {
  document.body.innerHTML = codex
  const { plugin } = recorder()
  const { close } = await startCore([plugin])
  try {
    document.body.insertAdjacentHTML("beforeend", menu)
    await nextFrame()
    const submenu = menu.replace('role="menu"', 'role="menu" aria-labelledby="radix-sub-trigger"')
    rightClick(document.querySelector("[data-app-action-sidebar-project-row]"))
    document.body.insertAdjacentHTML("beforeend", submenu.replace('id="radix-sub-trigger"', ""))
    await nextFrame()
    expect(document.querySelectorAll("[data-chatgpt-mod-menu-section]").length).toBe(0)
  } finally {
    await close()
  }
})

test("native menus built by the page get the entries of every target; the chosen one runs", async () => {
  document.body.innerHTML = codex
  Reflect.set(window, "electronBridge", { showContextMenu: () => Promise.resolve({ id: null }) })
  const bridge = fakeBridge()
  const { plugin, chosen } = recorder()
  const { close } = await startCore([plugin], { bridge: bridge.bridge })
  try {
    const paragraph = document.querySelector("[data-response-update-item] p")
    if (paragraph !== null) paragraph.innerHTML = '<a href="https://example.com/x">lien</a>'
    const link = document.querySelector("a[href]")
    link?.addEventListener("contextmenu", (event) => {
      event.preventDefault()
    })
    rightClick(link)
    const channel = "codex_desktop:show-context-menu"
    const items = bridge.interceptors.get(channel)?.([{ id: "copy-link", label: "Copier le lien" }])
    const list = readItems(items)
    expect(list.map((item) => item.label)).toEqual([
      "Copier le lien",
      "",
      "Mods",
      "assistant msg-1 chat-1: lien",
      "link https://example.com/x",
    ])
    const reply = bridge.replyInterceptors.get(channel)
    expect(reply?.({ id: "copy-link" })).toEqual({ id: "copy-link" })
    expect(reply?.({ id: list[4]?.id })).toEqual({ id: null })
    expect(chosen).toEqual(["link https://example.com/x"])
    expect(bridge.invoked.filter((call) => call.channel === "menu-prepare")).toEqual([])
  } finally {
    await close()
  }
})

test("menus built by the main process get the entries prepared at the right click", async () => {
  document.body.innerHTML = codex
  const bridge = fakeBridge()
  const { plugin, chosen } = recorder()
  const { close } = await startCore([plugin], { bridge: bridge.bridge })
  try {
    rightClick(document.querySelector("[data-response-update-item] p"))
    rightClick(document.querySelector("[data-codex-composer] p"))
    const prepared = bridge.invoked
      .filter((call) => call.channel === "menu-prepare")
      .map((call) => readPrepared(call.payload).items)
    expect(prepared.map((items) => items.map((item) => item.label))).toEqual([
      ["Mods", "assistant msg-1 chat-1: Réponse"],
      ["Mods", "composer Bonjour"],
    ])
    bridge.emit("menu-select", { id: prepared[0]?.[1]?.id })
    bridge.emit("menu-select", { id: prepared[1]?.[1]?.id })
    expect(chosen).toEqual(["composer Bonjour"])
  } finally {
    await close()
  }
})

test("without the preload, native-only targets are unsupported and the plugin stays active", async () => {
  document.body.innerHTML = codex
  const { plugin, support } = recorder()
  const { statuses, close } = await startCore([plugin])
  try {
    expect(statuses.map((status) => status.state)).toEqual(["active", "active"])
    expect(support.map((result) => result._tag)).toEqual([
      "Supported",
      "Unsupported",
      "Unsupported",
      "Unsupported",
    ])
  } finally {
    await close()
  }
})
