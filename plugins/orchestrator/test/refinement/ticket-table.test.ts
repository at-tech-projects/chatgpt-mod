import { expect, test } from "bun:test"

import { ticketTable } from "../../src/refinement/ticket-table.ts"
import { rentalPlan } from "./rental-plan.ts"

test("a ticket table becomes rows with backward prerequisites and shared context", () => {
  const plan = ticketTable(rentalPlan)
  expect(plan?.rows.map(({ title, depends, unresolved }) => [title, depends, unresolved])).toEqual([
    ["Valider une période de location", [], ""],
    ["Vérifier la disponibilité d’un vélo", [0], ""],
    ["Calculer le tarif d’une location", [0], ""],
    ["Produire un devis de location", [1, 2], ""],
  ])
  expect(plan?.rows[0]?.body).toContain("refuser les durées nulles")
  expect(plan?.context).toContain("Exemples de validation")
  expect(plan?.context).toContain("126 € total")
  expect(plan?.context).not.toContain("| Ticket |")
})

const table = (links: string) =>
  [
    "| Ticket | Périmètre | Prérequis |",
    "|---|---|---|",
    "| Import CSV | Lire le fichier | Aucun |",
    "| Import JSON | Lire le flux | Aucun |",
    "| Export | Écrire le fichier | " + links + " |",
  ].join("\n")

test("an unknown, ambiguous or later prerequisite stays visible for a person to check", () => {
  expect(ticketTable(table("Paiement"))?.rows[2]).toMatchObject({
    depends: [],
    unresolved: "Paiement",
  })
  expect(ticketTable(table("Import"))?.rows[2]).toMatchObject({ depends: [], unresolved: "Import" })
  expect(ticketTable(table("Import CSV, JSON"))?.rows[2]).toMatchObject({
    depends: [0, 1],
    unresolved: "",
  })
  const later = ticketTable(
    "| Ticket | Périmètre | Prérequis |\n|---|---|---|\n| A | Faire A | B |\n| B | Faire B | Aucun |",
  )
  expect(later?.rows[0]).toMatchObject({ depends: [], unresolved: "B" })
})

test("only one well-formed ticket table is imported", () => {
  const ticket = "| Ticket | Périmètre |\n|---|---|\n| A | Faire A |\n| B | Faire B |"
  expect(ticketTable(ticket)?.rows).toHaveLength(2)
  expect(ticketTable(ticket + "\n\n" + ticket.replaceAll("A", "C"))).toBeNull()
  expect(
    ticketTable("| Ticket | Périmètre |\n|---|---|\n| A | Faire A |\n| A | Encore |"),
  ).toBeNull()
  expect(ticketTable("| Ticket | Périmètre |\n|---|---|\n| A | Faire A |\n| B |  |")).toBeNull()
  expect(ticketTable("| Situation | Résultat |\n|---|---|\n| A | B |\n| C | D |")).toBeNull()
  expect(ticketTable("| Ticket | Périmètre |\n|---|---|\n| A | Faire A |")).toBeNull()
})
