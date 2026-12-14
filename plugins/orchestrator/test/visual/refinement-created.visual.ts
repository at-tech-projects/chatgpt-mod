import { Anchors } from "@chatgpt-mod/sdk"
import { createCodexSimulator } from "@chatgpt-mod/sdk/testing"
import { act, fireEvent, within } from "@testing-library/react"

import { plugin } from "../../src/index.tsx"
import { rentalPlan } from "../refinement/rental-plan.ts"

// The end of the sheet once the proposed split became tickets.
const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
const host = await sim.spawn(plugin)
const press = async (scope: HTMLElement, name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(await within(scope).findByRole("button", { name }))
  })
}
host.core.showChat(null)
const setup = host.core.anchor(Anchors.NewChat.Setup.id)
if (setup === null) throw new Error("Missing new chat setup")
await act(async () => {
  fireEvent.click(within(setup).getByRole("switch", { name: "Orchestrator" }))
  await Promise.resolve()
})
host.core.composer.draft.set("Louer des vélos")
await host.core.composer.sendNewChat()
const [turn] = sim.server.turns
if (turn === undefined) throw new Error("Missing root turn")
await act(async () => {
  await host.finish(turn.threadId, rentalPlan)
})
const panel = host.core.tabs.tab("orchestrator/ticket")
if (panel === null) throw new Error("Missing Suivi")
await press(panel, "Examiner le découpage")
await press(document.body, "Créer la sélection (4)")
await within(document.body).findByText("4 tickets créés")
