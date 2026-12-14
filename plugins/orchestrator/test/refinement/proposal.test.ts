import { expect, test } from "bun:test"

import { initialState, replacePart } from "../../src/refinement/state.ts"
import { fromProposal, pendingProposal } from "../../src/refinement/suggest.ts"
import { rentalPlan } from "./rental-plan.ts"

const titles = [
  "Valider une période de location",
  "Vérifier la disponibilité d’un vélo",
  "Calculer le tarif d’une location",
  "Produire un devis de location",
]

test("a proposed split opens on its results with the shared examples and its prerequisites", () => {
  const sheet = fromProposal(rentalPlan)
  expect(sheet.parts.map((part) => part.title)).toEqual(titles)
  expect(sheet.parts.map((part) => part.depends)).toEqual([[], [0], [0], [1, 2]])
  expect(sheet.parts[3]?.body).toContain("126 € total")
  expect(sheet.idea).toBe(rentalPlan)
  expect(sheet.plan).toMatch(/^[\da-f]{8}$/u)
  // The key follows the rows, not the sentences around the table.
  expect(fromProposal(rentalPlan + "\nCréez-les depuis Suivi.").plan).toBe(sheet.plan)
})

test("reopening resumes the same split and never replaces unfinished work", () => {
  const edited = fromProposal(rentalPlan)
  const renamed = {
    ...edited,
    parts: edited.parts.map((p, i) => (i === 0 ? { ...p, title: "Période" } : p)),
  }
  expect(fromProposal(rentalPlan, renamed)).toBe(renamed)
  const paused = { ...initialState("Autre idée", "Saisie personnelle"), paused: true }
  expect(fromProposal(rentalPlan, paused)).toBe(paused)
  const manual = {
    ...initialState("Autre idée", "Saisie personnelle"),
    parts: edited.parts.slice(0, 2),
  }
  expect(fromProposal(rentalPlan, manual)).toBe(manual)
})

test("a sheet still at the need keeps its fields, and a finished sheet gives way", () => {
  const need = {
    ...initialState("Louer des vélos", "Saisie personnelle"),
    decisions: "Prix en centimes",
  }
  const merged = fromProposal(rentalPlan, need)
  expect(merged.idea).toBe("Louer des vélos\n\n" + rentalPlan)
  expect(merged.decisions).toBe("Prix en centimes")
  expect(merged.parts[0]?.body).toContain("Prix en centimes")
  const done = {
    ...replacePart(fromProposal(rentalPlan.replace("Valider", "Contrôler")), 0, {
      createdId: "9",
    }),
    conversion: { id: "c", ticketIds: ["9"] },
  }
  // Other rows left aside: the earlier conversion is complete.
  done.parts = done.parts.slice(0, 1)
  const fresh = fromProposal(rentalPlan, done)
  expect(fresh.idea).toBe(rentalPlan)
  expect(fresh.conversion).toBeNull()
  expect(fresh.parts).toHaveLength(4)
})

test("the offer disappears once a ticket came from the split", () => {
  expect(pendingProposal(rentalPlan, undefined, [])?.rows).toHaveLength(4)
  expect(pendingProposal("Une seule idée, sans tableau.", undefined, [])).toBeNull()
  expect(pendingProposal(rentalPlan, undefined, ["Calculer le tarif d’une location"])).toBeNull()
  const sheet = fromProposal(rentalPlan)
  expect(pendingProposal(rentalPlan, sheet, [])).not.toBeNull()
  expect(pendingProposal(rentalPlan, replacePart(sheet, 0, { createdId: "1" }), [])).toBeNull()
})
