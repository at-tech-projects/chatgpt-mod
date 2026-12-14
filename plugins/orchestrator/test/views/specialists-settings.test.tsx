import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

GlobalRegistrator.register()
const { Anchors, defineStore, openStorage, PluginContext, Storage } =
  await import("@chatgpt-mod/sdk")
const { createCodexSimulator, fakeStorage, fakeTrackers, testCore } =
  await import("@chatgpt-mod/sdk/testing")
const { fireEvent, within } = await import("@testing-library/react")
const { plugin } = await import("../../src/index.tsx")
const { projectPreferences } = await import("../../src/tracking/preferences.ts")
const { click, required } = await import("../fixture.ts")
const { callAt, open } = await import("../orchestrator-driver.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const project = () => {
  const storage = fakeStorage()
  const [store, prefs] = Effect.runSync(
    Effect.all([
      openStorage({ projectId: "atlas", chatId: null }),
      projectPreferences("atlas"),
    ]).pipe(
      Effect.provideService(Storage, storage),
      Effect.provideService(PluginContext, {
        id: "orchestrator",
        name: "Orchestrator",
        publish: () => Effect.void,
      }),
    ),
  )
  return { storage, store, prefs }
}

const tracking = defineStore("tracking", 1, Schema.Unknown)
const legacy = { source: { kind: "markdown" }, concurrency: 1 } as const

test("missing and legacy project settings default to simple without rewriting storage", () => {
  const { store, prefs } = project()
  expect(Effect.runSync(prefs.read)).toMatchObject({ revision: 0, specialists: 0 })
  Effect.runSync(store.compareAndSet(tracking, 0, legacy))
  expect(Effect.runSync(prefs.read)).toEqual({
    ...legacy,
    revision: 1,
    specialists: 0,
    approval: "review",
    compaction: "threshold",
    coordination: null,
  })
  expect(Effect.runSync(store.read(tracking))).toEqual({ revision: 1, value: legacy })
})

test("invalid specialist counts fail on read and cannot overwrite a valid setting", () => {
  const { store, prefs } = project()
  let revision = Effect.runSync(prefs.set(0, legacy.source, 1, 4))
  for (const count of [1, -1, 2.5, 5, Number.NaN]) {
    const error = Effect.runSync(Effect.flip(prefs.set(revision, legacy.source, 1, count)))
    expect(error).toMatchObject({ _tag: "StorageError", code: "InvalidData" })
  }
  expect(Effect.runSync(prefs.read)).toEqual({
    ...legacy,
    revision,
    specialists: 4,
    approval: "review",
    compaction: "threshold",
    coordination: null,
  })
  for (const specialists of [1, 2.5, 5, "2", null, false]) {
    revision = Effect.runSync(store.compareAndSet(tracking, revision, { ...legacy, specialists }))
    expect(Effect.runSync(Effect.flip(prefs.read)).code).toBe("InvalidData")
  }
})

test("project settings keep the framing choice across tracker and budget edits and allow a reset", async () => {
  const { storage, prefs } = project()
  const core = testCore({ storage })
  core.workspace.projects.set({
    status: "ready",
    value: [
      { id: "atlas", name: "Atlas", roots: ["/atlas"] },
      { id: "luna", name: "Luna", roots: ["/luna"] },
    ],
  })
  const { close } = await core.start(plugin)
  try {
    const ui = within(required(core.anchor(Anchors.Settings.Section.id)))
    const choice = (name: string, checked = false) => ui.getByRole("radio", { name, checked })
    const save = () => ui.getByRole("button", { name: "Enregistrer" })
    const selectProject = async (name: string) => {
      await click(ui.getByRole("combobox", { name: "Projet" }))
      await click(within(document.body).getByRole("option", { name }))
    }

    const simple = await ui.findByRole("radio", { name: "Simple", checked: true })
    simple.focus()
    fireEvent.keyDown(simple, { key: "ArrowRight" })
    expect(document.activeElement).toBe(choice("2 spécialistes", true))
    await click(ui.getByRole("button", { name: "Annuler" }))
    expect(choice("Simple", true)).toBeDefined()
    expect(save().hasAttribute("disabled")).toBe(true)

    await click(choice("4 spécialistes"))
    await click(save())
    expect(Effect.runSync(prefs.read).specialists).toBe(4)
    expect(save().hasAttribute("disabled")).toBe(true)
    await click(ui.getByRole("combobox", { name: "Source des tickets" }))
    await click(within(document.body).getByRole("option", { name: /^Markdown/u }))
    await click(save())
    await click(ui.getByRole("button", { name: "Réduire le nombre de tâches" }))
    await click(save())
    expect(Effect.runSync(prefs.read)).toMatchObject({
      source: { kind: "markdown" },
      concurrency: 2,
      specialists: 4,
    })

    await selectProject("Luna")
    expect(choice("Simple", true)).toBeDefined()
    await click(choice("3 spécialistes"))
    await click(save())
    await selectProject("Atlas")
    expect(choice("4 spécialistes", true)).toBeDefined()
    await click(choice("Simple"))
    await click(save())
    expect(Effect.runSync(prefs.read).specialists).toBe(0)
    await selectProject("Luna")
    expect(choice("3 spécialistes", true)).toBeDefined()
  } finally {
    await close()
  }
})

test("the selected ticket keeps its launch settings through synthesis, even with paged results", async () => {
  const sim = createCodexSimulator({
    allowProtectedSession: true,
    allowWorktrees: true,
    trackers: fakeTrackers({ pageSize: 1 }),
  })
  const ui = await open(sim)
  try {
    const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
    const choose = async (name: string) => {
      await click(settings.getByRole("radio", { name }))
      await click(settings.getByRole("button", { name: "Enregistrer" }))
    }
    await ui.protect()
    await ui.create("Exporter le rapport")
    await ui.create("Synchronisation")
    await choose("2 spécialistes")
    expect(sim.server.turns).toHaveLength(0)
    await ui.press("Lancer")
    expect(sim.server.turns).toHaveLength(2)
    expect(callAt(sim, 0).text).toContain("Synchronisation")
    await choose("Simple")
    await ui.finish(callAt(sim, 1).threadId, "Tester la reconnexion")
    expect(sim.server.turns).toHaveLength(2)
    await ui.finish(callAt(sim, 0).threadId, "Conserver les modifications")
    expect(sim.server.turns).toHaveLength(3)
    expect(callAt(sim, 2).text).toContain("Tester la reconnexion")
    expect(callAt(sim, 2).text).toContain("Conserver les modifications")

    await ui.press(/Exporter le rapport/u)
    await ui.press("Lancer")
    expect(sim.server.turns).toHaveLength(4)
    expect(callAt(sim, 3).text).toContain("Exporter le rapport")
  } finally {
    await ui.close()
  }
})

test("project policies are opt-in, saved together and preserved by unrelated edits", async () => {
  const { storage, prefs, store } = project()
  const core = testCore({ storage })
  core.workspace.projects.set({
    status: "ready",
    value: [{ id: "atlas", name: "Atlas", roots: ["/atlas"] }],
  })
  const { close } = await core.start(plugin)
  try {
    const ui = within(required(core.anchor(Anchors.Settings.Section.id)))
    const choose = async (label: string, name: string) => {
      await click(await ui.findByRole("combobox", { name: label }))
      await click(within(document.body).getByRole("option", { name }))
    }
    const save = () => click(ui.getByRole("button", { name: "Enregistrer" }))
    const approval = "Approbation des spécifications"
    const compaction = "Compactage du contexte"
    await choose(approval, "Automatique sous conditions")
    await choose(compaction, "Après conversion")
    await click(ui.getByRole("button", { name: "Annuler" }))
    expect(ui.getByText("Fiche de relecture")).toBeDefined()
    expect(ui.getByText("Au seuil de 75 %")).toBeDefined()
    expect(Effect.runSync(prefs.read).revision).toBe(0)
    await choose(approval, "Manuelle")
    await choose(compaction, "Sur suggestion")
    await save()
    await click(ui.getByRole("button", { name: "Augmenter le nombre de tâches" }))
    await save()
    expect(Effect.runSync(prefs.read)).toMatchObject({
      approval: "manual",
      compaction: "suggest",
      concurrency: 4,
      revision: 2,
    })
    await choose(approval, "Automatique sous conditions")
    await choose(compaction, "Après conversion")
    await save()
    expect(Effect.runSync(store.read(tracking)).value).toMatchObject({
      approval: "automatic",
      compaction: "after-refinement",
      concurrency: 4,
    })
  } finally {
    await close()
  }
})

test("unknown policy values fail closed on read", () => {
  const { prefs, store } = project()
  let revision = 0
  for (const invalid of [{ approval: "auto" }, { compaction: null }, { compaction: true }]) {
    revision = Effect.runSync(store.compareAndSet(tracking, revision, { ...legacy, ...invalid }))
    expect(Effect.runSync(Effect.flip(prefs.read)).code).toBe("InvalidData")
  }
})
