import { afterAll, afterEach, expect, test } from "bun:test"

import type { SessionEvent, PluginContext as Owner, Storage as Persistence } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

import type { CompactionPolicy } from "../../src/tracking/preferences.ts"

GlobalRegistrator.register()
const { defineStore, openStorage, PluginContext, Storage } = await import("@chatgpt-mod/sdk")
const { createCodexSimulator, fakeStorage } = await import("@chatgpt-mod/sdk/testing")
const { within } = await import("@testing-library/react")
const { click } = await import("../fixture.ts")
const { open } = await import("../orchestrator-driver.ts")
const { projectPreferences } = await import("../../src/tracking/preferences.ts")
const { initialState, refinementStore, replacePart } = await import("../../src/refinement/state.ts")
const { split } = await import("../../src/refinement/guidance.ts")
const { projectCatalog, emptyCatalog } = await import("../../src/project/catalog.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const source = { kind: "sqlite" } as const
const checkpoint = defineStore("context-checkpoint", 1, Schema.Unknown)
const high = (threadId: string): SessionEvent => {
  const count = {
    totalTokens: 90,
    inputTokens: 90,
    outputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    reasoningOutputTokens: 0,
  }
  return {
    kind: "token-usage",
    threadId,
    turnId: "high",
    modelContextWindow: 100,
    last: count,
    total: count,
  }
}

const setup = async (compaction: CompactionPolicy) => {
  const storage = fakeStorage()
  const run = <A, E>(work: Effect.Effect<A, E, Persistence | Owner>) =>
    Effect.runSync(
      work.pipe(
        Effect.provideService(Storage, storage),
        Effect.provideService(PluginContext, {
          id: "orchestrator",
          name: "Orchestrator",
          publish: () => Effect.void,
        }),
      ),
    )
  const prefs = run(projectPreferences("project"))
  run(prefs.set(0, source, 3, 0, { approval: "review", compaction, coordination: null }))
  const sim = createCodexSimulator({ storage, allowProtectedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  const parent = await ui.protect()
  const db = run(openStorage({ projectId: "project", chatId: parent }))
  const saved = () => run(db.read(checkpoint))
  const sheet = {
    ...initialState("Exporter les documents", "discussion"),
    decisions: "Préserver les annotations",
    questions: "Faut-il inclure les archives ?",
  }
  return { sim, ui, parent, db, saved, sheet, run }
}

test("suggestions require a click and preserve the local sheet and unlaunched tickets until confirmation", async () => {
  const { sim, ui, parent, db, saved, sheet, run } = await setup("suggest")
  try {
    await ui.create("Exporter")
    run(db.compareAndSet(refinementStore(source), 0, sheet))
    await ui.emit(high(parent))
    expect(saved().revision).toBe(0)
    expect(sim.server.compactions).toEqual([])
    await ui.press("Compacter le contexte")
    expect(sim.server.compactions).toEqual([parent])
    expect(saved().value).toMatchObject({
      tickets: [],
      context: {
        source,
        refinementRevision: 1,
        refinement: sheet,
        references: [{ title: "Exporter", state: "open" }],
      },
    })
    expect(ui.find("Compacter le contexte").hasAttribute("disabled")).toBe(true)
    expect(ui.panel().textContent).toContain("en attente de confirmation")
    const done = { kind: "compacted", threadId: parent, turnId: "engine" } as const
    await ui.emit(done)
    await ui.emit(done)
    expect(ui.panel().textContent).toContain("Compactage confirmé par le moteur")
    expect(ui.find("Compacter le contexte").hasAttribute("disabled")).toBe(false)
    expect(sim.server.compactions).toEqual([parent])
    expect(sim.server.turns).toEqual([])
    expect(ui.core.composer.draft.get()).toBe("Brouillon intact")
  } finally {
    await ui.close()
  }
})

test.each(["confirmed", "links changed", "proof removed"] as const)(
  "after-refinement rechecks the conversion at idle without a new usage reading (%s)",
  async (outcome) => {
    const { sim, ui, parent, db, saved, sheet, run } = await setup("after-refinement")
    try {
      const parts = split(sheet, ["Exporter", "Vérifier"])
      run(
        db.compareAndSet(
          refinementStore(source),
          0,
          replacePart({ ...sheet, parts }, 1, { depends: [0] }),
        ),
      )
      await ui.emit(high(parent))
      expect(sim.server.compactions).toEqual([])
      await ui.emit({
        kind: "status",
        threadId: parent,
        status: { type: "active", activeFlags: ["waitingOnApproval"] },
      })
      await ui.press("Affiner un besoin")
      const form = within(document.body).getByRole("dialog", { name: "Affiner un besoin" })
      await click(within(form).getByRole("button", { name: "Créer la sélection (2)" }))
      const conversion = run(db.read(refinementStore(source))).value?.conversion
      expect(conversion?.ticketIds).toHaveLength(2)
      expect(saved().revision).toBe(0)
      expect(sim.server.compactions).toEqual([])
      const idle = { kind: "status", threadId: parent, status: { type: "idle" } } as const
      if (outcome === "links changed") {
        const project = run(openStorage({ projectId: "project", chatId: null }))
        run(project.transaction(projectCatalog(source), () => emptyCatalog))
      }
      if (outcome === "proof removed") run(db.transaction(refinementStore(source), () => null))
      await ui.emit(idle)
      await ui.emit(idle)
      if (outcome !== "confirmed") {
        expect(sim.server.compactions).toEqual([])
        expect(saved().revision).toBe(0)
        expect(ui.panel().textContent).toContain("Compactage non envoyé")
        return
      }
      expect(sim.server.compactions).toEqual([parent])
      const [first, second] = conversion?.ticketIds ?? []
      expect(saved().value).toMatchObject({
        tickets: [],
        context: {
          refinement: { conversion, decisions: sheet.decisions, questions: sheet.questions },
          references: [
            { id: second, title: "Vérifier" },
            { id: first, title: "Exporter" },
          ],
          relations: [{ id: second, links: { dependencies: [first], related: [first] } }],
        },
      })
      await ui.emit({ kind: "compacted", threadId: parent, turnId: "native" })
      await ui.emit(idle)
      await ui.press("Actualiser")
      expect(sim.server.compactions).toEqual([parent])
      expect(sim.server.turns).toEqual([])
    } finally {
      await ui.close()
    }
    const next = await open(sim, parent)
    try {
      await next.emit(high(parent))
      expect(sim.server.compactions).toEqual([parent])
    } finally {
      await next.close()
    }
  },
)

test.each(["threshold", "suggest"] as const)(
  "uncertain conversion blocks %s before the checkpoint",
  async (policy) => {
    const { sim, ui, parent, db, saved, sheet, run } = await setup(policy)
    try {
      run(db.compareAndSet(refinementStore(source), 0, { ...sheet, pendingTitle: "Incertain" }))
      if (policy === "threshold") await ui.emit(high(parent))
      else await ui.press("Compacter le contexte")
      expect(sim.server.compactions).toEqual([])
      expect(saved().revision).toBe(0)
      expect(ui.panel().textContent).toContain("Compactage non envoyé")
    } finally {
      await ui.close()
    }
  },
)
