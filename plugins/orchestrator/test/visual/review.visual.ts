import { fixture } from "../fixture.ts"
import { checks, child, development } from "../turns.ts"

const pilot = fixture()
pilot.options.agents = ["Atlas", "Vega", "Nova"].map((id) => child(id))
const ui = await pilot.open()
ui.edit("Objectif", "Ajouter un filtre de projets dans la barre latérale")
await ui.delegate("Atlas")
await pilot.finish(ui.core, "Filtrer les projets par nom en conservant la sélection courante.")
await ui.press("Valider la spécification v1")
await ui.delegate("Atlas")
await pilot.finish(ui.core, development("a34c3fa"))
await ui.delegate("Vega")
await pilot.finish(ui.core, "", checks("a34c3fa", 0))
await ui.delegate("Nova")
if (pilot.last().id !== "Nova" || !ui.view().textContent.includes("En attente du tour")) {
  throw new Error("Missing active reviewer")
}
