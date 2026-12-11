import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-context-menu"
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

const message = {
  kind: "message",
  messageId: "m1",
  chatId: "c1",
  turnId: "t1",
  role: "assistant",
  text: "Deux lignes\net la suite",
} as const

const run = async (select: (() => void) | null | undefined) => {
  await act(async () => {
    select?.()
    await Promise.resolve()
  })
}

test("a message menu quotes the message in the composer", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  const entries = core.contextMenu.open(message)
  expect(entries.map((entry) => entry.label)).toEqual(["Citer dans le composer"])
  await run(entries[0]?.select)
  expect(core.composer.draft.get()).toBe("> Deux lignes\n> et la suite\n\n")
  await close()
})

test("selected text in a message is quoted instead of the whole message", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  const selection = { kind: "selection", text: "la suite", editable: false } as const
  const entries = core.contextMenu.open(selection, message)
  expect(entries.map((entry) => entry.label)).toEqual(["Citer la sélection"])
  expect(core.contextMenu.open({ ...selection, editable: true }).length).toBe(0)
  await run(entries[0]?.select)
  expect(core.composer.draft.get()).toBe("> la suite\n\n")
  await close()
})

test("a chat menu has a submenu with the chat title and id; unloading removes the entries", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  const [entry] = core.contextMenu.open({ kind: "chat", chatId: "c42", title: "Fix login" })
  const submenu = entry?.submenu ?? []
  expect(submenu.map((item) => (item === "separator" ? "---" : item.label))).toEqual([
    "Titre : Fix login",
    "---",
    "Identifiant",
  ])
  const last = submenu[2]
  await run(last === "separator" ? null : last?.select)
  expect(core.composer.draft.get()).toBe("c42")
  await close()
  expect(core.contextMenu.open({ kind: "chat", chatId: "c42", title: null }).length).toBe(0)
})
