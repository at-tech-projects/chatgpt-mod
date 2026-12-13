import { expect, test } from "bun:test"

import { SearchField, TextArea, TextField } from "@chatgpt-mod/ui"
import { render } from "@testing-library/react"
import { useState } from "react"

import { useDom, user } from "../dom.ts"

useDom()

test("a text field is labelled, described and reports typed text", async () => {
  const values: Array<string> = []
  const view = render(
    <TextField
      label="Project name"
      description="Shown in the sidebar."
      onChange={(value) => {
        values.push(value)
      }}
    />,
  )
  const input = view.getByRole("textbox", { name: "Project name" })
  expect(view.getByText("Shown in the sidebar.").id).toBe(
    input.getAttribute("aria-describedby") ?? "",
  )
  await user().type(input, "abc")
  expect(values.at(-1)).toBe("abc")
})

test("an error marks the field invalid and replaces the description", () => {
  const view = render(<TextArea label="Prompt" description="Help" error="Required" />)
  const area = view.getByRole("textbox", { name: "Prompt" })
  expect(area.getAttribute("aria-invalid")).toBe("true")
  expect(view.getByText("Required").id).toBe(area.getAttribute("aria-describedby") ?? "")
  expect(view.queryByText("Help")).toBeNull()
})

const Search = () => {
  const [query, setQuery] = useState("")
  return (
    <SearchField value={query} onChange={setQuery} placeholder="Filter" shortcut="mod+shift+f" />
  )
}

test("the search field: shortcut focuses it, Escape and the clear button empty it", async () => {
  const view = render(<Search />)
  const field = view.getByRole("searchbox", { name: "Filter" })
  const u = user()
  await u.keyboard("{Control>}{Shift>}F{/Shift}{/Control}")
  expect(document.activeElement).toBe(field)
  await u.type(field, "docs")
  await u.keyboard("{Escape}")
  expect(field instanceof HTMLInputElement && field.value).toBe("")
  await u.type(field, "plan")
  await u.click(view.getByRole("button", { name: "Clear" }))
  expect(field instanceof HTMLInputElement && field.value).toBe("")
  expect(document.activeElement).toBe(field)
})
