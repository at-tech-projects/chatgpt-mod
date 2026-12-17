import { Anchors } from "@chatgpt-mod/sdk"
import { createCodexSimulator } from "@chatgpt-mod/sdk/testing"
import { act, fireEvent, within } from "@testing-library/react"
import { Effect } from "effect"

import { plugin } from "../../src/index.tsx"
import { click, required } from "../fixture.ts"
import { specification } from "../turns.ts"
import { isolate } from "./isolate.ts"
import { hasSheet, prepareStorage } from "./storage.ts"

const anchors = {
  settings: Anchors.Settings.Section.id,
  header: Anchors.Window.TitleBar.id,
  setup: Anchors.NewChat.Setup.id,
}
export type Surface =
  | keyof typeof anchors
  | "navigation"
  | "native"
  | "compaction"
  | "agent"
  | "saved"
  | "copies"
  | "removal"
  | "pending"
  | "paused"
  | "decision"
  | "target"
  | "closedHeader"

const inventory = (name: Surface) => name === "saved" || name === "copies" || name === "removal"
const simulator = async (name: Surface) => {
  const storage = await prepareStorage(name)
  return createCodexSimulator({
    storage,
    allowWorktrees: true,
    ...(name === "setup" || inventory(name)
      ? { allowGuardedSession: true }
      : { allowProtectedSession: true }),
  })
}

type Simulator = Awaited<ReturnType<typeof simulator>>
type Host = Awaited<ReturnType<Simulator["spawn"]>>
export const hostPreview = async (name: Surface) => {
  const sim = await simulator(name)
  const host = await sim.spawn(plugin)
  const { core } = host
  if (name === "setup") {
    core.showChat(null)
    isolate(required(core.anchor(anchors.setup)), 660)
    return
  }
  const projectTab = async () => {
    const [entry] = core.contextMenu.open({ kind: "project", projectId: "project", name: "Atlas" })
    await act(async () => {
      entry?.select?.()
      await Effect.runPromise(Effect.yieldNow)
    })
    const project = required(core.tabs.tab("orchestrator/project"))
    project.style.height = "740px"
    isolate(project, 900)
  }
  if (name === "navigation") return projectTab()
  const header = required(core.anchor(anchors.header))
  if (name === "closedHeader") {
    isolate(header, 660)
    return
  }
  await click(within(header).getByRole("button", { name: "Orchestrator" }))
  if (name === "settings" || name === "header") {
    isolate(required(core.anchor(anchors[name])), 660)
    return
  }
  await ticketPreview(name, host, sim, projectTab)
}

const ticketPreview = async (
  name: Surface,
  host: Host,
  sim: Simulator,
  projectTab: () => Promise<void>,
) => {
  const { core } = host
  const panel = required(core.tabs.tab("orchestrator/ticket"))
  const press = (label: string | RegExp) =>
    click(within(panel).getByRole("button", { name: label }))
  if (hasSheet(name)) {
    isolate(panel, 420)
    return
  }
  if (inventory(name)) {
    await click(within(panel).getByText("Session distincte avec contrôle local"))
    await press("Créer la session encadrée")
  } else await press("Session protégée distincte")
  if (name !== "compaction") {
    await press("Ajouter")
    await click(within(document.body).getByRole("menuitem", { name: "Nouveau ticket" }))
    const form = within(within(document.body).getByRole("dialog"))
    fireEvent.change(form.getByLabelText("Titre"), {
      target: { value: "Synchroniser un document" },
    })
    if (name === "target") {
      const transfer = new DataTransfer()
      transfer.setData("text/plain", "Synchroniser les modifications hors ligne.")
      fireEvent(
        form.getByLabelText("Description"),
        new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
      )
    }
    await click(form.getByRole("button", { name: "Créer" }))
    if (name === "target") {
      isolate(panel, 420)
      return
    }
    await press("Lancer")
    const [turn] = sim.server.turns
    if (!turn) throw new Error("Missing simulated agent")
    if (inventory(name)) {
      await prepareInventory(name, host, sim, press, turn.threadId)
      return projectTab()
    }
    if (name === "native")
      await host.emit({
        kind: "status",
        threadId: turn.threadId,
        status: { type: "active", activeFlags: ["waitingOnUserInput", "waitingOnApproval"] },
      })
    else await press(/Voir l’agent/u)
  }
  if (name === "agent") isolate(required(core.tabs.tab("orchestrator/agent")), 800)
  else isolate(panel, 420)
}

const prepareInventory = async (
  name: Surface,
  host: Host,
  sim: Simulator,
  press: (label: string) => Promise<void>,
  agent: string,
) => {
  await host.finish(agent, specification("Synchroniser un document"))
  await press("Relire la spécification")
  await click(
    within(within(document.body).getByRole("dialog")).getByRole("button", { name: "Valider" }),
  )
  const dev = sim.server.turns[1]
  if (!dev) throw new Error("Missing simulated developer")
  if (name === "saved") {
    sim.trees.write(dev.threadId, "sync.ts", "export const sync = true\n")
    await host.finish(dev.threadId, "Travail interrompu")
  }
  if (name === "removal") {
    sim.server.finish(dev.threadId, "Fin de la session")
    sim.server.unload(dev.threadId)
    sim.trees.authorize(false)
    await host.emit({ kind: "deleted", threadId: dev.threadId })
    sim.trees.authorize(true)
  }
}

export { draftStorage } from "./storage.ts"
