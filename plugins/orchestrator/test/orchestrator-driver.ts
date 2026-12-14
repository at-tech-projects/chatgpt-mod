import { expect } from "bun:test"

import { Anchors } from "@chatgpt-mod/sdk"
import type { createCodexSimulator } from "@chatgpt-mod/sdk/testing"
import { fireEvent, within } from "@testing-library/react"

import { plugin } from "../src/index.tsx"
import { click, required } from "./fixture.ts"

type Simulator = ReturnType<typeof createCodexSimulator>
export const open = async (sim: Simulator, chatId = "chat") => {
  const host = await sim.spawn(plugin)
  try {
    expect(host.statuses[0]?.state).toBe("active")
    const { core } = host
    if (chatId !== "chat") core.showChat(chatId)
    core.composer.draft.set("Brouillon intact")
    expect(core.anchor(Anchors.Composer.Toolbar.id)).toBeNull()
    const header = required(core.anchor(Anchors.Window.TitleBar.id))
    await click(within(header).getByRole("button", { name: "Orchestrator" }))
    const panel = () => required(core.tabs.tab("orchestrator/ticket"))
    const find = (name: string | RegExp) => within(panel()).getByRole("button", { name })
    const press = async (name: string | RegExp) => {
      if (name !== "Valider") return click(find(name))
      const trigger = find("Relire la spécification")
      expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
      await click(trigger)
      const dialog = within(document.body).getByRole("dialog", { name: /^Spécification · /u })
      expect(dialog.textContent).toContain("Critères d’acceptation")
      expect(dialog.textContent).toContain("Tâches")
      await click(within(dialog).getByRole("button", { name: "Valider" }))
    }
    const add = async (name: string) => {
      await press("Ajouter")
      await click(within(document.body).getByRole("menuitem", { name }))
      return within(within(document.body).getByRole("dialog"))
    }
    const create = async (title: string) => {
      const form = await add("Nouveau ticket")
      fireEvent.change(form.getByLabelText("Titre"), { target: { value: title } })
      await click(form.getByRole("button", { name: /^Créer(?: sur GitHub)?$/u }))
    }
    const protect = async () => {
      await press("Session protégée distincte")
      const root = core.conversation.get().chatId
      if (root === null || root === chatId) throw new Error(panel().textContent)
      expect(core.composer.draft.get()).toBe("Brouillon intact")
      return root
    }
    return { ...host, panel, find, press, add, create, protect }
  } catch (error) {
    await host.close()
    throw error
  }
}

export const callAt = (sim: Simulator, index: number) => {
  const call = sim.server.turns.at(index)
  if (!call) throw new Error("Missing simulated turn " + String(index))
  return call
}
