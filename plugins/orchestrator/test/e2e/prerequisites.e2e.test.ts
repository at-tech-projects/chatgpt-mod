import { afterAll, afterEach, expect, test, setDefaultTimeout } from "bun:test"

import type { PluginContext as Owner, Storage as Persistence } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { checks, development, review, specification } from "../turns.ts"

// The diamond replays four full ticket cycles, which can exceed Bun’s default timeout on Windows CI.
setDefaultTimeout(20_000)

GlobalRegistrator.register()
const { openStorage, PluginContext, Storage } = await import("@chatgpt-mod/sdk")
const { createCodexSimulator, fakeStorage } = await import("@chatgpt-mod/sdk/testing")
const { within } = await import("@testing-library/react")
const { click } = await import("../fixture.ts")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { projectCatalog, blank } = await import("../../src/project/catalog.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const source = { kind: "sqlite" } as const
const titles = ["Période", "Tarif", "Disponibilité", "Devis"]

const setup = async () => {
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
  const sim = createCodexSimulator({ storage, allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
  await ui.press("Créer la session encadrée")
  await titles.reduce(async (previous, title) => {
    await previous
    await ui.create(title)
  }, Promise.resolve())
  // Tickets 2 and 3 need 1. Ticket 4 needs 2 and 3.
  const links = { "1": [], "2": ["1"], "3": ["1"], "4": ["2", "3"] } as const
  const project = run(openStorage({ projectId: "project", chatId: null }))
  run(
    project.transaction(projectCatalog(source), (current) => ({
      entries: Object.entries(links).map(([id, dependencies]) => ({
        id,
        hidden: false,
        links: { ...blank, dependencies: [...dependencies] },
      })),
      claims: current?.claims ?? [],
      sessions: current?.sessions ?? [],
    })),
  )
  await ui.press("Actualiser")
  return { sim, ui }
}

type Setup = Awaited<ReturnType<typeof setup>>
const label = (id: number) => "#" + String(id) + " " + (titles[id - 1] ?? "")
const select = async (ui: Setup["ui"], id: number) => {
  // The first match is the row of the ticket list. Prerequisite links follow it.
  const [row] = within(ui.panel()).getAllByRole("button", {
    name: new RegExp("^" + label(id), "u"),
  })
  if (row === undefined) throw new Error("Missing ticket row " + label(id))
  await click(row)
  return within(within(ui.panel()).getByRole("group", { name: "Actions pour " + label(id) }))
}

// Specification, development on the given revision, tests and an approving review.
const deliver = async ({ sim, ui }: Setup, id: number, revision: string) => {
  await click((await select(ui, id)).getByRole("button", { name: "Lancer" }))
  const last = () => callAt(sim, sim.server.turns.length - 1)
  await ui.finish(last().threadId, specification(label(id)))
  await ui.press("Valider")
  const dev = last()
  sim.trees.commit(dev.threadId, revision)
  await ui.finish(dev.threadId, development(revision))
  await ui.finish(last().threadId, { items: checks(revision, 0).items ?? [] })
  await ui.finish(last().threadId, review(revision, true))
}

const integrate = async (ui: Setup["ui"], id: number) => {
  await click((await select(ui, id)).getByRole("button", { name: "Intégrer" }))
  const dialog = within(within(document.body).getByRole("dialog", { name: "Intégrer le ticket" }))
  await click(dialog.getByRole("button", { name: "Confirmer l’intégration" }))
}

test("a diamond of tickets starts from reviewed prerequisites and integrates by fast-forward", async () => {
  const f = await setup()
  const { sim, ui } = f
  const [one = "", two = "", three = "", four = ""] = ["1", "2", "3", "4"].map((digit) =>
    digit.repeat(40),
  )
  const firstCheckouts = () =>
    sim.trees.acquisitions
      .filter((item) => item.head !== null)
      .map(({ bases, head }) => ({ bases, head }))
  const main = () => sim.trees.main().head
  try {
    await deliver(f, 1, one)
    await deliver(f, 2, two)
    await deliver(f, 3, three)
    // Tickets 2 and 3 start from the reviewed revision of 1 while the main branch has not moved.
    expect(firstCheckouts()).toEqual([
      { bases: [], head: "0".repeat(40) },
      { bases: [one], head: one },
      { bases: [one], head: one },
    ])
    await deliver(f, 4, four)
    const diamond = firstCheckouts().at(-1)
    expect(diamond?.bases.toSorted()).toEqual([one, two, three])
    expect(sim.trees.parents(diamond?.head ?? "")).toEqual([two, three])
    expect(sim.trees.parents(four)).toEqual([diamond?.head ?? ""])
    expect(main()).toBe("0".repeat(40))

    await integrate(ui, 2)
    expect(main()).toBe(two)
    expect(ui.panel().textContent).toContain("Intégré dans main · 2222222")
    await integrate(ui, 3)
    expect(main()).toBe(two)
    expect(ui.panel().textContent).toContain("Avance rapide impossible")
    sim.trees.editMain()
    await integrate(ui, 4)
    expect(main()).toBe(two)
    expect(ui.panel().textContent).toContain("La copie principale contient des modifications")
    sim.trees.editMain(false)
    await integrate(ui, 4)
    expect(main()).toBe(four)
    expect(ui.panel().textContent).toContain("Intégré dans main · 4444444")
    await integrate(ui, 3)
    expect(main()).toBe(four)
    expect(within(ui.panel()).queryByRole("button", { name: "Intégrer" })).toBeNull()
    expect(ui.panel().textContent).toContain("Intégré dans main · 4444444")
    expect(sim.trees.integrations.map(({ revision }) => revision)).toEqual([
      two,
      three,
      four,
      four,
      three,
    ])
    expect(new Set(sim.trees.integrations.map(({ key }) => key)).size).toBe(3)
  } finally {
    await ui.close()
  }
})

const launch = async ({ ui }: Setup, id: number) => {
  await click((await select(ui, id)).getByRole("button", { name: "Lancer" }))
}

test("conflicting prerequisites block the dependent ticket before any checkout", async () => {
  const f = await setup()
  const { sim, ui } = f
  try {
    await deliver(f, 1, "1".repeat(40))
    await deliver(f, 2, "2".repeat(40))
    await deliver(f, 3, "3".repeat(40))
    sim.trees.conflicting("3".repeat(40))
    const before = sim.trees.acquisitions.length
    await launch(f, 4)
    expect(ui.panel().textContent).toContain("ne se combinent pas sans conflit")
    expect(sim.trees.acquisitions.slice(before).map(({ head }) => head)).toEqual([null])
    expect(sim.trees.active()).toEqual([])
    expect(sim.trees.main().head).toBe("0".repeat(40))
  } finally {
    await ui.close()
  }
})

test("an older host explains that a manual merge is still needed", async () => {
  const f = await setup()
  const { sim, ui } = f
  try {
    await deliver(f, 1, "1".repeat(40))
    sim.trees.legacyHost()
    await launch(f, 2)
    expect(ui.panel().textContent).toContain("Départ depuis les prérequis refusé")
    expect(ui.panel().textContent).toContain("fusion manuelle reste nécessaire")
    expect(sim.trees.active()).toEqual([])
    await integrate(ui, 1)
    expect(ui.panel().textContent).toContain("ne sait pas intégrer un ticket")
    expect(sim.trees.main().head).toBe("0".repeat(40))
  } finally {
    await ui.close()
  }
})
