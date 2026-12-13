import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { within, waitFor } = await import("@testing-library/react")
const { plugin } = await import("../../src/index.tsx")
const { callAt } = await import("../orchestrator-driver.ts")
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

test("with the switch on, the first message starts a guarded session and launches its ticket", async () => {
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
    await waitFor(() => {
      expect(sim.server.turns).toHaveLength(1)
    })
    expect(ui.core.conversation.get().chatId).toBe(root)
    expect(ui.core.tabs.tab("orchestrator/ticket")).not.toBeNull()
    const call = callAt(sim, 0)
    expect(sim.server.thread(call.threadId).parentThreadId).toBe(root)
    expect(call.text).toContain("Retrouver mon brouillon")
    expect(sim.trees.accessRequests).toHaveLength(1)
    expect(sim.server.thread(root).turns.map((turn) => turn.items[0]?.kind)).toEqual([
      "agent-dispatch",
    ])
    expect(sim.server.thread("chat").turns).toEqual([])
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
