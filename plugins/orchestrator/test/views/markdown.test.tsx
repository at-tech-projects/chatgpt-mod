import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

GlobalRegistrator.register()
const { cleanup, render, screen, within } = await import("@testing-library/react")
const { Markdown } = await import("../../src/views/markdown.tsx")
const { preview } = await import("../../src/views/model.ts")
afterEach(cleanup)
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

// The criteria table an Analyst agent produced during the macOS end-to-end run.
const criteria = [
  "## 2. Critères d’acceptation",
  "",
  "| Entrée | Résultat attendu |",
  "|---|---|",
  "| `Café Crème` | `cafe-creme` |",
  "| `Noël à l'Hôtel` | `noel-a-l-hotel` |",
  "| Chaîne vide | Chaîne vide |",
  "",
  "- Les accents ne provoquent aucune séparation de mot.",
].join("\n")

// Happy DOM gives no implicit role to th and td: read the cells of each row directly.
const rows = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .map((row) => Array.from(row.children, (cell) => cell.textContent))

const headers = (table: HTMLElement) =>
  Array.from(within(table).getAllByRole("row")[0]?.children ?? [], (cell) =>
    cell instanceof HTMLElement ? [cell.tagName, cell.style.textAlign] : [],
  )

test("a Markdown table renders as a table with its header, cells and inline code", () => {
  render(<Markdown text={criteria} />)
  const table = screen.getByRole("table")
  expect(rows(table)).toEqual([
    ["Entrée", "Résultat attendu"],
    ["Café Crème", "cafe-creme"],
    ["Noël à l'Hôtel", "noel-a-l-hotel"],
    ["Chaîne vide", "Chaîne vide"],
  ])
  expect(headers(table).map(([tag]) => tag)).toEqual(["TH", "TH"])
  expect(within(table).getByText("cafe-creme").tagName).toBe("CODE")
  expect(screen.queryByText(/\|---/u)).toBeNull()
  expect(screen.getByRole("list").textContent).toContain("aucune séparation")
})

test("alignment, escaped pipes, missing outer pipes and uneven rows follow GitHub", () => {
  const text = ["a | b | c", ":-- | :-: | --:", "x \\| y | 2", "only", "1 | 2 | 3 | 4"].join("\n")
  render(<Markdown text={text} />)
  const table = screen.getByRole("table")
  expect(rows(table)).toEqual([
    ["a", "b", "c"],
    ["x | y", "2", ""],
    ["only", "", ""],
    ["1", "2", "3"],
  ])
  expect(headers(table).map(([, align]) => align)).toEqual(["left", "center", "right"])
})

test("a table ends at a blank line or another block, not at a line without pipes", () => {
  render(<Markdown text={"| a | b |\n|---|---|\n| 1 | 2 |\nsuite\n- point\n\nfin"} />)
  expect(rows(screen.getByRole("table"))).toEqual([
    ["a", "b"],
    ["1", "2"],
    ["suite", ""],
  ])
  expect(screen.getByRole("listitem").textContent).toBe("point")
  expect(screen.getByText("fin").tagName).toBe("DIV")
})

test("text that only looks like a table stays text", () => {
  const samples = [
    "a | b\nplain line",
    "| a | b |\n|---|\n| 1 | 2 |",
    "a - b\n- - -",
    "| a |\n\n|---|",
  ]
  for (const text of samples) {
    const { unmount } = render(<Markdown text={text} />)
    expect(screen.queryByRole("table")).toBeNull()
    unmount()
  }
})

test("short previews read table rows as cells and skip the delimiter row", () => {
  expect(preview("| Entrée | Résultat |\n|---|---|\n| `Café` | `cafe` |")).toBe(
    "Entrée · Résultat Café · cafe",
  )
})
