import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within, waitFor } = await import("@testing-library/react")
const { plugin } = await import("../../src/index.tsx")
const { callAt, open } = await import("../orchestrator-driver.ts")
const { click, required } = await import("../fixture.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

type Simulator = ReturnType<typeof createCodexSimulator>
const brief =
  "Retrouver mon brouillon\nQuand je passe du chat A au chat B puis reviens au chat A, je retrouve le texte non envoyé."

/** The new-chat screen of the simulated project, with the plugin loaded. */
const newChat = async (sim: Simulator) => {
  const host = await sim.spawn(plugin)
  host.core.showChat(null)
  const toggle = () =>
    within(required(host.core.anchor(Anchors.NewChat.Setup.id))).getByRole("switch", {
      name: "Orchestrator",
    })
  return { ...host, toggle }
}

test("a project question reaches the root without spawning an agent", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const ui = await newChat(sim)
  try {
    await click(ui.toggle())
    const question = "Quels tickets sont en cours ?"
    ui.core.composer.draft.set(question)
    expect(await ui.core.composer.sendNewChat()).toBe(true)
    const [root] = sim.server.created
    if (root === undefined) throw new Error("Missing session")
    expect(callAt(sim, 0).threadId).toBe(root)
    // Finished agents keep counting toward the limit. Several tickets need more than the default.
    expect(sim.server.threadCapacity(root)).toBe(48)
    expect(callAt(sim, 0).text).toContain(question)
    expect(sim.trees.accessRequests).toHaveLength(0)
    await ui.finish(root, "Aucun ticket.")
    expect(sim.server.created).toEqual([root])
    expect(sim.server.thread(root).turns[0]?.items.map((item) => item.kind)).toEqual([
      "user-message",
      "agent-message",
    ])
    expect(required(ui.core.tabs.tab("orchestrator/ticket")).textContent).toContain(
      "Le découpage proposé par la racine apparaît ici",
    )
    expect(await ui.core.composer.submit("Bonjour", "chat")).toBe("Bonjour")
  } finally {
    await ui.close()
  }
})

test("the root prepares a ticket from a reply and delegates only after an explicit launch", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const ui = await newChat(sim)
  try {
    ui.core.composer.draft.set(brief)
    expect(await ui.core.composer.sendNewChat()).toBe("codex")
    await click(ui.toggle())
    expect(ui.toggle().getAttribute("aria-checked")).toBe("true")
    expect(await ui.core.composer.sendNewChat()).toBe(true)
    const [root] = sim.server.created
    if (root === undefined) throw new Error("Missing session")
    expect(sim.server.thread(root)).toMatchObject({
      parentThreadId: null,
      name: "Retrouver mon brouillon",
    })
    expect(ui.core.composer.draft.get()).toBe("")
    expect(ui.core.conversation.get().chatId).toBe(root)
    expect(ui.core.tabs.tab("orchestrator/ticket")).not.toBeNull()
    const actions = within(required(ui.core.anchor(Anchors.Composer.Above.id)))
    await click(actions.getByRole("button", { name: "Déplier le pilotage" }))
    const proposal = "Conserver les brouillons\nUn brouillon distinct par conversation."
    await ui.finish(root, proposal)
    await click(await actions.findByRole("button", { name: "Créer depuis la réponse" }))
    const form = within(within(document.body).getByRole("dialog"))
    expect(form.getByLabelText("Description").textContent).toContain(proposal)
    await click(form.getByRole("button", { name: "Créer" }))
    expect(sim.server.created).toEqual([root])
    expect(sim.trees.accessRequests).toHaveLength(0)
    const status = await ui.core.composer.submit("Quel sujet ?", root)
    expect(status).toContain("Conserver les brouillons")
    expect(status).not.toContain("Un brouillon distinct")
    await click(actions.getByRole("button", { name: "Lancer" }))
    await waitFor(() => {
      expect(sim.server.turns).toHaveLength(2)
    })
    const call = callAt(sim, 1)
    expect(sim.server.thread(call.threadId).parentThreadId).toBe(root)
    expect(call.text).toContain(proposal)
    expect(sim.trees.accessRequests).toHaveLength(1)
    expect(sim.server.thread(root).turns.map((turn) => turn.items[0]?.kind)).toEqual([
      "user-message",
      "agent-dispatch",
    ])
    expect(await ui.core.composer.submit("Où en est-on ?", root)).toContain("Spécification")
    await click(actions.getByRole("button", { name: "Replier le pilotage" }))
    expect(actions.queryByRole("button", { name: "Voir l’agent" })).toBeNull()
    expect(actions.getByRole("button", { name: "Déplier le pilotage" }).textContent).toContain(
      "Spécification",
    )
    expect(await ui.core.composer.submit("Bonjour", call.threadId)).toBe("Bonjour")
    expect(sim.server.thread("chat").turns).toEqual([])
  } finally {
    await ui.close()
  }
})

test("an existing project ticket can be discussed and extended without starting work", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true })
  const first = await open(sim)
  try {
    await first.create("Interface")
    await first.create("Export")
  } finally {
    await first.close()
  }
  const ui = await newChat(sim)
  try {
    await click(ui.toggle())
    ui.core.composer.draft.set("Quel ticket pour un besoin CSV ?")
    expect(await ui.core.composer.sendNewChat()).toBe(true)
    const { threadId, text } = callAt(sim, 0)
    expect(text).toContain("Interface")
    expect(text).toContain("Export")
    const proposal = "Sur #2, proposer un export CSV."
    await ui.finish(threadId, proposal)
    const actions = within(required(ui.core.anchor(Anchors.Composer.Above.id)))
    await click(actions.getByRole("button", { name: "Déplier le pilotage" }))
    await click(await actions.findByRole("button", { name: "Ajouter au ticket" }))
    const form = within(within(document.body).getByRole("dialog"))
    expect(form.getByLabelText("Titre")).toHaveProperty("value", "Export")
    expect(form.getByLabelText("Description").textContent).toContain(proposal)
    await click(form.getByRole("button", { name: "Enregistrer" }))
    expect(required(ui.core.tabs.tab("orchestrator/ticket")).textContent).toContain("export CSV")
    await click(actions.getByRole("button", { name: "Choisir un ticket" }))
    await click(within(within(document.body).getByRole("dialog")).getByText("#1 Interface"))
    expect(await ui.core.composer.submit("Sujet actif ?", threadId)).toContain("#1 (sélection)")
    expect(sim.server.created).toEqual([threadId])
    expect(sim.server.turns).toHaveLength(1)
  } finally {
    await ui.close()
  }
})

test("launching the suggested ticket keeps it selected for approval in the root", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const first = await open(sim)
  try {
    await first.create("Interface")
    await first.create("Export")
  } finally {
    await first.close()
  }
  const ui = await newChat(sim)
  try {
    await click(ui.toggle())
    ui.core.composer.draft.set("Quel sujet peut-on lancer ?")
    expect(await ui.core.composer.sendNewChat()).toBe(true)
    const { threadId } = callAt(sim, 0)
    await ui.finish(threadId, "Le ticket #2 Export.")
    const actions = within(required(ui.core.anchor(Anchors.Composer.Above.id)))
    await click(actions.getByRole("button", { name: "Déplier le pilotage" }))
    await click(await actions.findByRole("button", { name: "Lancer" }))
    const dispatch = sim.server.thread(threadId).turns.at(-1)
    if (!dispatch) throw new Error("Missing dispatch")
    await ui.emit({ kind: "turn-completed", threadId, turn: dispatch })
    expect(await ui.core.composer.submit("Sujet actif ?", threadId)).toContain("#2 (sélection)")
    await ui.finish(callAt(sim, 1).threadId, specification("Ajouter le CSV."))
    expect(actions.queryByRole("button", { name: "Valider" })).toBeNull()
    await click(await actions.findByRole("button", { name: "Relire la spécification" }))
    const dialog = within(document.body).getByRole("dialog", { name: "Spécification · #2 Export" })
    expect(dialog.textContent).toContain("Ajouter le CSV.")
    expect(dialog.textContent).toContain("Passage 1")
    expect(sim.server.turns).toHaveLength(2)
    await click(within(dialog).getByRole("button", { name: "Valider" }))
    expect(callAt(sim, 2).text).toContain("Ajouter le CSV.")
    expect(callAt(sim, 2).text).toContain("Export")
  } finally {
    await ui.close()
  }
})

test("a launch while the root is responding waits for another explicit request", async () => {
  const sim = createCodexSimulator({
    allowGuardedSession: true,
    requestWorktreeAccess: "Available",
  })
  const first = await open(sim)
  try {
    await first.create("Interface")
  } finally {
    await first.close()
  }
  const ui = await newChat(sim)
  try {
    await click(ui.toggle())
    ui.core.composer.draft.set("Quel est le sujet ?")
    expect(await ui.core.composer.sendNewChat()).toBe(true)
    const { threadId } = callAt(sim, 0)
    const panel = within(required(ui.core.tabs.tab("orchestrator/ticket")))
    await click(panel.getByRole("button", { name: "Lancer" }))
    expect(sim.trees.accessRequests).toHaveLength(0)
    await ui.finish(threadId, "Interface")
    expect(sim.server.created).toEqual([threadId])
    await click(panel.getByRole("button", { name: "Lancer" }))
    expect(sim.trees.accessRequests).toHaveLength(1)
    expect(sim.server.turns).toHaveLength(2)
  } finally {
    await ui.close()
  }
})

test("a conversation during an existing cycle defers the next agent until the reply", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    await click(within(ui.panel()).getByText("Session distincte avec contrôle local"))
    await ui.press("Créer la session encadrée")
    const root = ui.core.conversation.get().chatId
    const start = sim.server.service.startTurn
    if (!start || root === null) throw new Error("Missing session")
    await ui.create("Améliorer les exports")
    await ui.press("Lancer")
    const analyst = callAt(sim, 0)
    await ui.finish(analyst.threadId, specification("Ajouter le CSV."))
    // Native user submission is independent of the plugin's delegation reservation.
    await Effect.runPromise(
      start(root, await ui.core.composer.submit("Quelles sont les étapes ?", root)),
    )
    await ui.press("Valider")
    expect(sim.server.created).toEqual([root, analyst.threadId])
    await ui.finish(root, "Le développement suit la validation.")
    await waitFor(() => {
      expect(sim.server.turns).toHaveLength(3)
    })
    expect(callAt(sim, 2).text).toContain("Ajouter le CSV.")
    expect(sim.server.thread(callAt(sim, 2).threadId).parentThreadId).toBe(root)
  } finally {
    await ui.close()
  }
})

test("a lost first turn reply keeps the draft and never retries or delegates", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true })
  const ui = await newChat(sim)
  try {
    await click(ui.toggle())
    ui.core.composer.draft.set(brief)
    sim.server.loseNextReply("startTurn")
    expect(await ui.core.composer.sendNewChat()).toBe(false)
    expect(ui.core.composer.draft.get()).toBe(brief)
    expect(ui.core.notices.at(-1)?.title).toBe("Premier envoi non confirmé.")
    expect(sim.server.created).toHaveLength(1)
    expect(sim.server.turns).toHaveLength(1)
    expect(sim.trees.accessRequests).toHaveLength(0)
  } finally {
    await ui.close()
  }
})

test("an empty message or a refused session keeps the draft and starts nothing", async () => {
  const sim = createCodexSimulator({ allowGuardedSession: true })
  const ui = await newChat(sim)
  try {
    await click(ui.toggle())
    ui.core.composer.draft.set("  ")
    expect(await ui.core.composer.sendNewChat()).toBe(false)
    ui.core.composer.draft.set(brief)
    expect(await ui.core.composer.sendNewChat({ cwd: "C:/elsewhere", model: null })).toBe(false)
    expect(await ui.core.composer.sendNewChat({ cwd: null, model: null })).toBe(false)
    expect(ui.core.composer.draft.get()).toBe(brief)
    expect(sim.server.created).toEqual([])
    expect(ui.core.conversation.get().chatId).toBeNull()
    await click(ui.toggle())
    expect(await ui.core.composer.sendNewChat()).toBe("codex")
  } finally {
    await ui.close()
  }
})

test("without a local guard the switch stays off and Codex keeps its own send", async () => {
  const ui = await newChat(createCodexSimulator({ allowWorktrees: true }))
  try {
    expect(ui.toggle().hasAttribute("disabled")).toBe(true)
    expect(ui.toggle().getAttribute("aria-checked")).toBe("false")
    expect(await ui.core.composer.sendNewChat()).toBe("codex")
  } finally {
    await ui.close()
  }
})

test.each([
  [
    "Je te propose un ticket **Recherche**. Pour vérifier le résultat :\n- Saisir cafe retrouve Café.\n- Effacer la saisie restitue tout.\n\nÇa te convient ?",
    false,
  ],
  [
    "## Recherche\n\n**Critères d’acceptation**\n- Saisir cafe retrouve Café.\n- Effacer la saisie restitue tout.",
    true,
  ],
] as const)(
  "a single proposal reaches both refinement entry points without splitting its checks · %s",
  async (reply, ready) => {
    const sim = createCodexSimulator({ allowGuardedSession: true })
    const ui = await newChat(sim)
    try {
      await click(ui.toggle())
      ui.core.composer.draft.set("Retrouver une note")
      expect(await ui.core.composer.sendNewChat()).toBe(true)
      await ui.finish(callAt(sim, 0).threadId, reply)
      const actions = within(required(ui.core.anchor(Anchors.Composer.Above.id)))
      await click(actions.getByRole("button", { name: "Déplier le pilotage" }))
      expect(actions.queryByRole("button", { name: "Créer depuis la réponse" }) !== null).toBe(
        ready,
      )
      const panel = within(required(ui.core.tabs.tab("orchestrator/ticket")))
      const check = async (node: HTMLElement) => {
        await click(node)
        const dialog = within(within(document.body).getByRole("dialog"))
        const idea = await dialog.findByLabelText("Besoin")
        expect(idea).toHaveProperty("value", reply.split("\n\nÇa")[0])
        expect(dialog.queryByText(/Découpage conseillé/u)).toBeNull()
        await click(dialog.getByRole("button", { name: "Close" }))
      }
      await check(await panel.findByRole("button", { name: "Affiner un besoin" }))
      await check(await actions.findByRole("button", { name: "Affiner un besoin" }))
      expect(sim.server.created).toHaveLength(1)
    } finally {
      await ui.close()
    }
  },
)
