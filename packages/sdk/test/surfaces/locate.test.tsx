import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  Anchors,
  definePanel,
  definePlugin,
  defineSetting,
  defineTab,
  mount,
  Panels,
  registerPanel,
  registerTab,
  Settings,
  settingsSection,
  Slots,
  Tabs,
} from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Schema } from "effect"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

let panels: Panels["Service"] | undefined
let tabs: Tabs["Service"] | undefined
const demo = definePlugin({
  id: "demo",
  inject: [Slots, Settings, Panels, Tabs],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      panels = yield* Panels
      tabs = yield* Tabs
      yield* mount(Anchors.Message.Actions, () => <button type="button">Copier</button>)
      yield* registerPanel(
        definePanel({ id: "notes", title: "Notes", component: () => <p>Brouillon</p> }),
      )
      yield* registerTab(
        defineTab({ id: "board", title: "Board", component: () => <p>Tableau</p> }),
      )
      yield* settingsSection([defineSetting("greeting", Schema.String, "Bonjour")])
    }),
})

const service = <A,>(value: A | undefined) => {
  if (value === undefined) throw new Error("the plugin did not start")
  return value
}

test("locate finds what plugins mounted with the same targets as the window", async () => {
  const message = { messageId: "m", chatId: "c", turnId: null, role: "assistant" } as const
  const core = testCore({
    instances: { [Anchors.Message.Actions.id]: [message, { ...message, messageId: "n" }] },
  })
  const host = await core.start(demo)
  try {
    const texts = (target: string) => core.locate(target).map((node) => node.textContent)
    expect(texts("anchor:message.actions")).toEqual(["Copier", "Copier"])
    expect(core.locate("anchor:message.actions")).toEqual(core.anchors("message.actions"))
    expect(core.locate("section:demo")).toHaveLength(1)
    expect(core.locate("section:demo")[0]?.querySelector("input")).not.toBeNull()
    expect(texts("panel:demo/notes")).toEqual([])
    await act(() => Effect.runPromise(service(panels).open("demo", "notes", "side")))
    expect(texts("panel:demo/notes")).toEqual(["Brouillon"])
    expect(core.locate("panel:demo/notes")[0]).toBe(core.panel("demo/notes") ?? undefined)
    await act(() => Effect.runPromise(service(tabs).open("demo", "board")))
    expect(texts("tab:demo/board")).toEqual(["Tableau"])
    expect(core.locate("tab:demo/board")[0]).toBe(core.tabs.tab("demo/board") ?? undefined)
    for (const target of ["demo", "anchor:", "panel:notes", "button:demo", "section:other"])
      expect(core.locate(target)).toEqual([])
  } finally {
    await host.close()
    core.dispose()
  }
  expect(core.locate("anchor:message.actions")).toEqual([])
})

test("an open tab stays after its plugin unloads and shows its content again on restart", async () => {
  const core = testCore()
  const first = await core.start(demo)
  try {
    await act(() => Effect.runPromise(service(tabs).open("demo", "board")))
    await act(() => Effect.runPromise(service(panels).open("demo", "notes", "tab")))
  } finally {
    await first.close()
  }
  const texts = (target: string) => core.locate(target).map((node) => node.textContent)
  // Codex keeps plugin tabs open (docs/adr/0023): their content says the plugin is gone.
  expect(core.tabs.view().tabs.map((tab) => tab.id)).toEqual(["demo/board", "demo/notes"])
  expect(texts("tab:demo/board")).toEqual(["Contenu indisponible : demo/board n'est pas actif."])
  expect(texts("tab:demo/notes")).toEqual(["Contenu indisponible : demo/notes n'est pas actif."])
  const second = await core.start(demo)
  try {
    expect(texts("tab:demo/board")).toEqual(["Tableau"])
    expect(texts("tab:demo/notes")).toEqual(["Brouillon"])
  } finally {
    await second.close()
    core.dispose()
  }
})

test("plugins mounted on the same anchor share one element per instance, as in the window", async () => {
  const quote = definePlugin({
    id: "quote",
    inject: [Slots, Settings],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        yield* mount(Anchors.Message.Actions, () => <button type="button">Citer</button>)
        yield* settingsSection([defineSetting("prefix", Schema.String, ">")])
      }),
  })
  const message = { messageId: "m", chatId: "c", turnId: null, role: "assistant" } as const
  const core = testCore({
    instances: { [Anchors.Message.Actions.id]: [message, { ...message, messageId: "n" }] },
  })
  const host = await core.start(demo, quote)
  try {
    const actions = core.locate("anchor:message.actions")
    expect(actions.map((node) => node.textContent)).toEqual(["CopierCiter", "CopierCiter"])
    expect(core.locate("anchor:settings.section")).toHaveLength(1)
    const [settings] = core.locate("anchor:settings.section")
    for (const plugin of ["demo", "quote"]) {
      const [section] = core.locate(`section:${plugin}`)
      expect(section?.parentElement).toBe(settings)
    }
  } finally {
    await host.close()
    core.dispose()
  }
})
