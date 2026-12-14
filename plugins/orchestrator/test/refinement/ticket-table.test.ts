import { expect, test } from "bun:test"

import { ticketPlan } from "../../src/refinement/ticket-table.ts"
import { rentalList, rentalPlan } from "./rental-plan.ts"

const summary = (text: string) =>
  ticketPlan(text)?.rows.map(({ title, depends, unresolved }) => [title, depends, unresolved])

const rental = [
  ["Valider une période de location", [], ""],
  ["Vérifier la disponibilité d’un vélo", [0], ""],
  ["Calculer le tarif d’une location", [0], ""],
  ["Produire un devis de location", [1, 2], ""],
]

test("a ticket table becomes rows with backward prerequisites and shared context", () => {
  const plan = ticketPlan(rentalPlan)
  expect(summary(rentalPlan)).toEqual(rental)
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
  expect(ticketPlan(table("Paiement"))?.rows[2]).toMatchObject({
    depends: [],
    unresolved: "Paiement",
  })
  expect(ticketPlan(table("Import"))?.rows[2]).toMatchObject({ depends: [], unresolved: "Import" })
  expect(ticketPlan(table("Import CSV, JSON"))?.rows[2]).toMatchObject({
    depends: [0, 1],
    unresolved: "",
  })
  const later = ticketPlan(
    "| Ticket | Périmètre | Prérequis |\n|---|---|---|\n| A | Faire A | B |\n| B | Faire B | Aucun |",
  )
  expect(later?.rows[0]).toMatchObject({ depends: [], unresolved: "B" })
  expect(ticketPlan(table("3"))?.rows[2]).toMatchObject({ depends: [], unresolved: "3" })
  expect(ticketPlan(table("Ticket 1 (Import JSON)"))?.rows[2]).toMatchObject({
    depends: [],
    unresolved: "Ticket 1 (Import JSON)",
  })
})

test.each([
  ["1, 2", [0, 1]],
  ["#1 et #2", [0, 1]],
  ["Ticket 1 + ticket 2", [0, 1]],
  ["T1 & T2", [0, 1]],
  ["Ticket 2 (Import JSON)", [1]],
  ["Import CSV and JSON", [0, 1]],
  ["—", []],
  ["Néant", []],
  ["None", []],
])("the prerequisite %p refers to earlier rows by title or number", (links, depends) => {
  expect(ticketPlan(table(links))?.rows[2]).toMatchObject({ depends, unresolved: "" })
})

test.each([
  ["| Title | Scope | Depends on |", "None"],
  ["| Fonctionnalité | Description | Dépendances |", "Aucune"],
  ["| Ticket proposé | Objectif | Pré-requis |", ""],
  ["| Livrable | Détails | Dépend de |", "-"],
  ["| Work item | Goal | Prerequisites |", "n/a"],
])("the header %p is read as a ticket table", (header, empty) => {
  const text = [
    header,
    "|---|---|---|",
    "| Lire les notes | Charger le carnet | " + empty + " |",
    "| **Chercher une note** | Trouver par titre | Lire les notes |",
  ].join("\n")
  expect(summary(text)).toEqual([
    ["Lire les notes", [], ""],
    ["Chercher une note", [0], ""],
  ])
})

test("a numbering column does not replace the title column", () => {
  const text = [
    "| Ticket | Titre | Périmètre | Prérequis |",
    "|---|---|---|---|",
    "| T1 | Lire les notes | Charger le carnet | Aucun |",
    "| T2 | Chercher une note | Trouver par titre | T1 |",
  ].join("\n")
  expect(summary(text)).toEqual([
    ["Lire les notes", [], ""],
    ["Chercher une note", [0], ""],
  ])
})

test("only one well-formed ticket table is imported", () => {
  const ticket = "| Ticket | Périmètre |\n|---|---|\n| A | Faire A |\n| B | Faire B |"
  expect(ticketPlan(ticket)?.rows).toHaveLength(2)
  expect(ticketPlan(ticket + "\n\n" + ticket.replaceAll("A", "C"))).toBeNull()
  expect(
    ticketPlan("| Ticket | Périmètre |\n|---|---|\n| A | Faire A |\n| A | Encore |"),
  ).toBeNull()
  expect(ticketPlan("| Ticket | Périmètre |\n|---|---|\n| A | Faire A |\n| B |  |")).toBeNull()
  expect(ticketPlan("| Situation | Résultat |\n|---|---|\n| A | B |\n| C | D |")).toBeNull()
  expect(ticketPlan("| Tâche | Description |\n|---|---|\n| A | B |\n| C | D |")).toBeNull()
  expect(ticketPlan("| Ticket | Périmètre |\n|---|---|\n| A | Faire A |")).toBeNull()
})

test("a numbered list with prerequisite lines gives the same rows as the table", () => {
  const plan = ticketPlan(rentalList)
  expect(summary(rentalList)).toEqual(rental)
  expect(plan?.rows[1]?.body).toBe(
    "Détecter les chevauchements du même vélo et autoriser les locations consécutives",
  )
  expect(plan?.context).toContain("Exemples de validation")
  expect(plan?.context).toContain("1. Départ et retour le même jour")
  expect(plan?.context).toContain("Hors périmètre")
  expect(plan?.context).not.toContain("Prérequis")
})

test.each([
  [
    "bold titles and bulleted fields",
    "1. **Lire les notes**\n   - **Périmètre :** charger le carnet\n   - **Prérequis :** aucun\n2. **Chercher une note**\n   - **Périmètre :** trouver par titre\n   - **Prérequis :** ticket 1",
  ],
  [
    "fields without indentation and a blank line between items",
    "1) Lire les notes\nPrérequis : aucun\nPérimètre : charger le carnet\n\n2) Chercher une note\nPrérequis : Lire les notes\nPérimètre : trouver par titre",
  ],
  [
    "numbered headings with a ticket prefix",
    "### 1. Ticket 1 · Lire les notes\n\n  Périmètre : charger le carnet\n  Prérequis : —\n\n### 2. Ticket 2 · Chercher une note\n\n  Périmètre : trouver par titre\n  Prérequis : 1",
  ],
  [
    "a detail after the title and English labels",
    "1. **Lire les notes** — charger le carnet\n2. **Chercher une note** — trouver par titre\n   Depends on: #1",
  ],
])("a numbered list with %s is read", (_, text) => {
  const plan = ticketPlan("Voici le découpage proposé.\n\n" + text + "\n\nÀ valider ensemble.")
  expect(
    plan?.rows.map(({ title, body, depends, unresolved }) => [title, body, depends, unresolved]),
  ).toEqual([
    ["Lire les notes", "charger le carnet", [], ""],
    ["Chercher une note", "trouver par titre", [0], ""],
  ])
  expect(plan?.context).toBe("Voici le découpage proposé.\n\nÀ valider ensemble.")
})

const list = (links: string) =>
  [
    "1. Import CSV",
    "   Prérequis : 3",
    "2. Import JSON",
    "   Prérequis : aucun",
    "3. Export",
    "   Prérequis : " + links,
  ].join("\n")

test("a list prerequisite that is unknown, ambiguous or later stays for a person to check", () => {
  expect(ticketPlan(list("Import"))?.rows.map((row) => [row.depends, row.unresolved])).toEqual([
    [[], "3"],
    [[], ""],
    [[], "Import"],
  ])
  expect(ticketPlan(list("1, Paiement"))?.rows[2]).toMatchObject({
    depends: [0],
    unresolved: "1, Paiement",
  })
})

test("other numbered lists are not ticket plans", () => {
  expect(
    ticketPlan("1. Ouvrir le carnet\n2. Chercher « cafe »\n3. Voir « Café du matin »"),
  ).toBeNull()
  const missing = "1. A\n   Prérequis : aucun\n2. B\n3. C\n   Prérequis : A"
  expect(ticketPlan(missing)).toBeNull()
  const twice = "1. A\n   Prérequis : aucun\n2. B\n   Prérequis : A"
  expect(ticketPlan(twice + "\n\nAutre option\n\n" + twice)).toBeNull()
  const both = twice + "\n\n| Ticket | Périmètre |\n|---|---|\n| C | Faire C |\n| D | Faire D |"
  expect(ticketPlan(both)).toBeNull()
  expect(ticketPlan("1. A\n   Prérequis : aucun")).toBeNull()
  expect(summary("1. A\n2. B\n   Prérequis : A")).toEqual([
    ["A", [], ""],
    ["B", [0], ""],
  ])
})
