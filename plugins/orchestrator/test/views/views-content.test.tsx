import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { TicketProgress } from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { cleanup, fireEvent, render, screen } = await import("@testing-library/react")
const { Timeline } = await import("../../src/views/tracking/timeline.tsx")
afterEach(cleanup)
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("short activity previews omit Markdown headings and keep issue numbers", async () => {
  const { preview } = await import("../../src/views/model.ts")
  expect(preview("# Spécification\n\n## Objectif\n- **Vérifier** `a+b`\n#142 validé\nSuite")).toBe(
    "Vérifier a+b #142 validé …",
  )
  expect(preview("Mot ".repeat(120)).length).toBeLessThanOrEqual(261)
  const report = "Résultat ".repeat(25) + "Les 8 tests sont réussis."
  expect(preview(report + " Aucun blocage.")).toBe(report + " …")
})

const review: TicketProgress = {
  id: "142",
  phase: "Revue",
  state: "blocked",
  agent: "Ada",
  detail: "À corriger",
  history: [],
  steps: [
    {
      label: "Tests",
      state: "done",
      attempt: 1,
      proof: { version: "a".repeat(40), text: "12 tests réussis" },
      evidence: "a".repeat(40) + " · 12 tests réussis",
    },
    {
      label: "Revue",
      state: "blocked",
      attempt: 2,
      evidence: [
        "## Périmètre",
        "- **Vérifier** `compteur.js`",
        "- <img src=x>",
        "",
        "1. [Documentation](https://example.org)",
        "2. ![Schéma](https://example.org/sample.png)",
        "```js",
        "  // **brut**",
        "```",
      ].join("\r\n"),
    },
  ],
}

test("the current proof renders a safe Markdown subset and leaves external content inert", () => {
  render(<Timeline {...review} />)
  expect(screen.getByRole("heading", { name: "Périmètre" })).toBeDefined()
  expect(screen.getByText("Vérifier").tagName).toBe("STRONG")
  expect(screen.getByText("compteur.js").tagName).toBe("CODE")
  expect(screen.getByText("<img src=x>").tagName).toBe("LI")
  expect(screen.getByText("// **brut**").textContent).toBe("  // **brut**")
  expect(screen.getByText(/Documentation/u).parentElement?.tagName).toBe("OL")
  expect(screen.queryByRole("link")).toBeNull()
  expect(screen.queryByRole("img", { name: "Schéma" })).toBeNull()
  expect(screen.getByText("À corriger")).toBeDefined()
})

test("finished steps retain their proof without displaying a commit hash or losing focus", () => {
  const { container } = render(<Timeline {...review} />)
  const tests = screen.getByRole("button", { name: "Preuve · Tests", expanded: false })
  expect(screen.queryByText("12 tests réussis")).toBeNull()
  tests.focus()
  fireEvent.click(tests)
  expect(document.activeElement).toBe(tests)
  expect(tests.getAttribute("aria-expanded")).toBe("true")
  expect(screen.getByText("12 tests réussis")).toBeDefined()
  expect(container.textContent).not.toContain("a".repeat(40))
  expect(screen.getByRole("img", { name: "Terminé" })).toBeDefined()
  expect(screen.getByRole("img", { name: "Bloqué" })).toBeDefined()
  fireEvent.click(tests)
  expect(screen.queryByText("12 tests réussis")).toBeNull()
})

test("the version stays with the disclosure and the same proof is only shown once", () => {
  const phase = "Spécification"
  const detail = "## Objectif\nGarder le brouillon"
  const step = {
    label: phase,
    state: "waiting",
    attempt: 2,
    proof: { version: "v2", text: detail, turnId: "01a26c4a-1a60-7af3-a244-3a944edb4cc3" },
    evidence: "v2 · " + detail,
  } as const
  const view = render(<Timeline {...review} phase={phase} detail={detail} steps={[step]} />)
  const proof = screen.getByRole("button", { name: "Preuve v2 · Spécification", expanded: true })
  expect(screen.getByText("Garder le brouillon")).toBeDefined()
  fireEvent.click(proof)
  expect(screen.queryByText("Garder le brouillon")).toBeNull()
  const retry = {
    ...step,
    attempt: 3,
    proof: { version: "v3", text: "Nouvelle proposition" },
    evidence: "v3 · Nouvelle proposition",
  }
  view.rerender(<Timeline {...review} phase={phase} detail="" steps={[retry]} />)
  expect(screen.getByText("Nouvelle proposition")).toBeDefined()
  expect(screen.getByText("Passage 3")).toBeDefined()
})
