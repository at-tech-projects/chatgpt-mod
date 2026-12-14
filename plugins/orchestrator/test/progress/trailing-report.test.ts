import { expect, test } from "bun:test"

import type { SessionTurn } from "@chatgpt-mod/sdk"

import { requestedPaths } from "../../src/progress/reports.ts"
import { turn } from "../turns.ts"

const message = (text: string): SessionTurn => ({
  ...turn("reply"),
  status: "completed",
  items: [{ kind: "agent-message", id: "message", text }],
})
const request = {
  revision: null,
  evidence: "Le commit est impossible. Les tests passent.",
  commitPaths: ["stay-price.js", "stay-price.test.js"],
}

// Observed with Sonnet: one sentence, a blank line, then the report.
test("a report introduced by a sentence still requests its commit", () => {
  const intro = "Le commit a été refusé par les permissions Git, donc HEAD n'a pas changé."
  expect(requestedPaths(message(intro + "\n\n" + JSON.stringify(request)))).toEqual(
    request.commitPaths,
  )
  const fenced = intro + "\n\n```json\n" + JSON.stringify(request) + "\n```"
  expect(requestedPaths(message(fenced))).toEqual(request.commitPaths)
})

test("a doubt before the report or text after it never requests a commit", () => {
  const report = JSON.stringify(request)
  expect(requestedPaths(message("Faut-il garder ce nom ?\n" + report))).toBeUndefined()
  expect(
    requestedPaths(message("Voici le rapport.\n" + report + "\nEt une suite.")),
  ).toBeUndefined()
  expect(requestedPaths(message("Voici le rapport.\n{ invalide"))).toBeUndefined()
})
