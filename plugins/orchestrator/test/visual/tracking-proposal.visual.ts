import { Anchors } from "@chatgpt-mod/sdk"
import { createCodexSimulator } from "@chatgpt-mod/sdk/testing"
import { act, fireEvent, within } from "@testing-library/react"

import { plugin } from "../../src/index.tsx"
import { rentalPlan } from "../refinement/rental-plan.ts"

// The Suivi panel right after the root proposed a split, and the end of the sheet after creation.
const sim = createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })
const host = await sim.spawn(plugin)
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
await within(panel).findByRole("region", { name: "Découpage proposé" })
// Show only the side panel, at the width of the real one.
for (let node: HTMLElement = panel; node.parentElement !== null; node = node.parentElement)
  for (const sibling of Array.from(node.parentElement.children))
    if (sibling !== node && sibling instanceof HTMLElement) sibling.style.display = "none"
panel.style.width = "420px"
