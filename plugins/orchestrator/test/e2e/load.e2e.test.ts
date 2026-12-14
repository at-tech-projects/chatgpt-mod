import { afterAll, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { checks, specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within, fireEvent } = await import("@testing-library/react")
const { specialists } = await import("../../src/batch/workflow.ts")
const { open, callAt } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")

afterAll(async () => {
  await GlobalRegistrator.unregister()
})

type UI = Awaited<ReturnType<typeof open>>
const tickets = [
  { title: "Factures", sha: "ab73e241".repeat(5) },
  { title: "Commandes", sha: "c351b20f".repeat(5) },
  { title: "Devis", sha: "94d2f857".repeat(5) },
]

// Finish concurrent agents in a fixed order so each simulated notification has settled.
const inOrder = <T>(items: readonly T[], perform: (item: T) => Promise<unknown>) =>
  items.reduce(async (previous, item) => {
    await previous
    await perform(item)
  }, Promise.resolve())

const start = async (ui: UI) => {
  const settings = within(required(ui.core.anchor(Anchors.Settings.Section.id)))
  await click(settings.getByRole("radio", { name: "4 spécialistes" }))
  const increase = settings.getByRole("button", { name: "Augmenter le nombre de tâches" })
  for (let i = 3; i < 12; i++) fireEvent.click(increase)
  await click(settings.getByRole("button", { name: "Enregistrer" }))
  await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
  await click(within(ui.panel()).getByRole("radio", { name: "24 agents" }))
  await ui.press("Créer la session encadrée")
  const parent = ui.core.conversation.get().chatId
  if (parent === null || parent === "" || parent === "chat")
    throw new Error("Missing dedicated parent")
  await inOrder(tickets, ({ title }) => ui.create(title))
  const form = await ui.add("Préparer un lot")
  for (const box of form.getAllByRole("checkbox")) fireEvent.click(box)
  await click(form.getByRole("button", { name: "Lancer 3 tickets" }))
  return parent
}

const findings: Record<string, string> = {
  Périmètre: "La remise fixe s’applique une fois par ligne, à partir de dix unités.",
  Validation: "Comparer les montants nets pour huit séries de quantités de zéro à onze.",
  Expérience: "Afficher le prix unitaire, la remise et le total sur la même ligne accessible.",
  Risques: "Recalculer depuis le prix brut après chaque édition pour éviter une double remise.",
  Synthèse: "Déduire 100 centimes dès dix unités et afficher le net sans arrondi intermédiaire.",
  Diff: "Le calcul des lignes utilise des centimes entiers et la vue affiche la remise séparément.",
  Tests: "Les 96 montants calculés correspondent aux attentes, y compris au seuil de dix unités.",
  Revue: "Seuil, recalcul et affichage vérifiés sur les cas suivants. Aucun écart relevé.",
}

const report = (title: string, stage: string) => {
  const rows = Array.from({ length: 96 }, (_, i) => {
    const units = i % 12
    const price = 100 + 17 * i
    const discount = units >= 10 ? 100 : 0
    const net = units * price - discount
    return `${stage} — ${title}, ligne ${i} avec ${units} unités à ${price} centimes, remise ${discount} centimes, net attendu ${net} centimes.`
  })
  return [stage + " — " + title, findings[stage], ...rows].join("\n")
}

const sized = (reply: string) => {
  const bytes = new TextEncoder().encode(reply).byteLength
  expect(bytes).toBeGreaterThanOrEqual(8 * 1024)
  expect(bytes).toBeLessThanOrEqual(12 * 1024)
  return reply
}

const reviewProofs = async (ui: UI, title: string, sha: string) => {
  const row = ui.find(new RegExp(title, "u"))
  expect(row.textContent).toContain("Terminé")
  await click(row)
  await ui.press("Détails techniques")
  const dialog = within(document.body).getByRole("dialog")
  const details = dialog.textContent
  for (const stage of Object.keys(findings)) {
    expect(details).toContain(report(title, stage))
  }
  expect(details).toContain(sha)
  expect(details).toContain("bun test")
  for (const other of tickets) {
    if (other.title !== title) expect(details).not.toContain(other.sha)
  }
  fireEvent.keyDown(dialog, { key: "Escape" })
}

// Replaying 24 agents with large durable reports can exceed Bun’s default timeout in CI.
test("three tickets and 24 guarded agents retain full evidence and exact commits across restart", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    allowWorktrees: true,
  })
  const { server, trees } = sim
  let ui = await open(sim)
  try {
    const parent = await start(ui)
    expect(server.threadCapacity(parent)).toBe(24)
    const wave = (total: number, count = 3) => {
      expect(server.turns).toHaveLength(total)
      const active = trees.active()
      expect(active).toHaveLength(count)
      expect(new Set(active.map((tree) => tree.branch)).size).toBe(count)
      return Array.from({ length: count }, (_, i) => {
        const call = callAt(sim, total - 1 - i)
        const tree = active.find((item) => item.id === call.threadId)
        if (!tree) throw new Error("Missing worktree for " + call.threadId)
        expect(tree.cwd).toBe(call.cwd)
        expect(server.thread(call.threadId).parentThreadId).toBe(parent)
        const matches = tickets.filter(({ title }) => call.text.includes(title))
        const [ticket] = matches
        if (!ticket || matches.length !== 1) throw new Error("Ambiguous ticket for " + call.turnId)
        return { ...call, ...ticket, branch: tree.branch }
      })
    }

    await inOrder(wave(12, 12), async (call) => {
      expect(call.readOnly).toBe(true)
      const role = specialists.find((item) => call.text.includes(item.brief))
      if (!role) throw new Error("Missing specialist for " + call.turnId)
      await ui.finish(call.threadId, sized(report(call.title, role.label)))
    })
    const branches = new Map<string, string>()
    await inOrder(wave(15), async (call) => {
      expect(call.readOnly).toBe(true)
      expect(call.text).toContain("spécification unique")
      for (const role of specialists) {
        expect(call.text).toContain(JSON.stringify(report(call.title, role.label)))
      }
      branches.set(call.title, call.branch)
      await ui.finish(call.threadId, sized(specification(report(call.title, "Synthèse"))))
    })
    expect(server.turns).toHaveLength(15)
    expect(trees.active()).toEqual([])
    await inOrder(tickets, async ({ title }) => {
      await ui.press(new RegExp(title, "u"))
      await ui.press("Valider")
    })

    await inOrder(wave(18), async ({ title, sha, text, branch, threadId, readOnly }) => {
      expect(readOnly).toBe(false)
      expect(branches.get(title)).toBe(branch)
      expect(text).toContain(JSON.stringify(report(title, "Synthèse")))
      trees.commit(threadId, sha)
      expect(trees.head(threadId)).toBe(sha)
      await ui.finish(
        threadId,
        sized(JSON.stringify({ revision: sha, evidence: report(title, "Diff") })),
      )
    })
    await inOrder(wave(21), async ({ title, sha, text, branch, threadId }) => {
      expect(branches.get(title)).toBe(branch)
      expect(trees.head(threadId)).toBe(sha)
      expect(text).toContain(sha)
      expect(text).toContain(JSON.stringify(report(title, "Diff")))
      const reply = sized(
        JSON.stringify({
          revision: sha,
          command: "bun test",
          exitCode: 0,
          evidence: report(title, "Tests"),
        }),
      )
      const command = checks(sha, 0).items?.find((item) => item.kind === "command")
      if (!command) throw new Error("Missing command evidence")
      await ui.finish(threadId, {
        items: [command, { kind: "agent-message", id: "report", text: reply }],
      })
    })

    const reviews = wave(24)
    expect(trees.released).toHaveLength(21)
    expect(ui.core.composer.draft.get()).toBe("Brouillon intact")
    await ui.close()
    ui = await open(sim, parent)
    expect(wave(24)).toEqual(reviews)
    await inOrder(reviews, async ({ title, sha, text, branch, threadId }) => {
      expect(branches.get(title)).toBe(branch)
      expect(trees.head(threadId)).toBe(sha)
      expect(text).toContain(sha)
      expect(text).toContain(JSON.stringify(report(title, "Tests")))
      await ui.finish(
        threadId,
        sized(JSON.stringify({ revision: sha, approved: true, evidence: report(title, "Revue") })),
      )
    })

    await inOrder(tickets, ({ title, sha }) => reviewProofs(ui, title, sha))
    const agents = server.turns.map((call) => call.threadId)
    expect(agents).toHaveLength(24)
    expect(new Set(agents).size).toBe(24)
    expect(new Set(server.turns.map((call) => call.turnId)).size).toBe(24)
    expect(new Set(server.turns.map((call) => call.cwd)).size).toBe(24)
    expect(server.created).toEqual([parent, ...agents])
    expect(trees.released.toSorted()).toEqual(agents.toSorted())
    expect(trees.active()).toEqual([])
    const coordination = server.thread(parent).turns
    expect(coordination).toHaveLength(24)
    expect(coordination.map((turn) => turn.items)).toMatchObject(
      agents.map((id) => [
        { kind: "agent-dispatch" },
        {
          kind: "agent-call",
          tool: "spawnAgent",
          status: "completed",
          senderThreadId: parent,
          receiverThreadIds: [id],
        },
      ]),
    )
    expect(server.thread("chat").turns).toEqual([])
    expect(ui.core.conversation.get().chatId).toBe(parent)
    expect(ui.core.composer.draft.get()).toBe("Brouillon intact")
  } finally {
    await ui.close()
  }
}, 20_000)
