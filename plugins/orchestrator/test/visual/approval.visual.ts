import { fixture } from "../fixture.ts"

const pilot = fixture()
const ui = await pilot.open()
ui.edit("Objectif", "Conserver le brouillon après une reconnexion")
await ui.delegate("writer")
await pilot.finish(
  ui.core,
  "Restaurer le dernier brouillon dans le chat d’origine. Vérifier la reconnexion et le passage dans un autre chat.",
)
ui.button("Valider la spécification v1")
