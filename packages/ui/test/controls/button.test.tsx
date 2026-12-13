import { expect, test } from "bun:test"

import { Button, IconButton, Tooltip } from "@chatgpt-mod/ui"
import { fireEvent, render } from "@testing-library/react"

import { useDom, user } from "../dom.ts"

useDom()

test("a button reports clicks, defaults to type=button and exposes its variant", async () => {
  const clicks: Array<string> = []
  const view = render(
    <Button
      color="primary"
      variant="solid"
      onClick={() => {
        clicks.push("save")
      }}
    >
      Save
    </Button>,
  )
  const button = view.getByRole("button", { name: "Save" })
  await user().click(button)
  expect(clicks).toEqual(["save"])
  expect(button.getAttribute("type")).toBe("button")
  expect(button.dataset["color"]).toBe("primary")
  expect(button.dataset["variant"]).toBe("solid")
})

test("a loading button is busy and ignores clicks; a disabled one cannot be pressed", async () => {
  const clicks: Array<string> = []
  const view = render(
    <>
      <Button
        loading
        onClick={() => {
          clicks.push("loading")
        }}
      >
        Send
      </Button>
      <Button
        disabled
        onClick={() => {
          clicks.push("disabled")
        }}
      >
        Delete
      </Button>
    </>,
  )
  const send = view.getByRole("button", { name: "Send" })
  expect(send.getAttribute("aria-busy")).toBe("true")
  await user().click(send)
  await user().click(view.getByRole("button", { name: "Delete" }))
  expect(clicks).toEqual([])
})

test("components share one kit stylesheet, hoisted into the document head", () => {
  render(
    <>
      <Button>One</Button>
      <Button>Two</Button>
      <IconButton icon="search" label="Search" />
    </>,
  )
  const sheets = [...document.head.querySelectorAll("style")].filter((style) =>
    style.textContent.includes(".cgm-button"),
  )
  expect(sheets).toHaveLength(1)
  expect(sheets[0]?.textContent).toContain("--cgm-primary-solid-bg")
})

test("an icon button is named by its label and shows it as a tooltip on hover and focus", async () => {
  const view = render(<IconButton icon="settings" label="Settings" shortcut="mod+," />)
  const button = view.getByRole("button", { name: "Settings" })
  const tooltip = view.getByRole("tooltip", { hidden: true })
  const u = user()
  expect(tooltip.hidden).toBe(true)
  await u.hover(button)
  expect(tooltip.hidden).toBe(false)
  expect(tooltip.textContent).toContain("Settings")
  expect(tooltip.textContent).toContain("Ctrl")
  await u.unhover(button)
  expect(tooltip.hidden).toBe(true)
  await u.tab()
  expect(tooltip.hidden).toBe(false)
  fireEvent.keyDown(button, { key: "Escape" })
  expect(tooltip.hidden).toBe(true)
})

test("a tooltip with other text describes its trigger", () => {
  const view = render(
    <Tooltip content="Opens the project in the editor">
      <Button>Open</Button>
    </Tooltip>,
  )
  const tooltip = view.getByRole("tooltip", { hidden: true })
  expect(view.getByRole("button", { name: "Open" }).getAttribute("aria-describedby")).toBe(
    tooltip.id,
  )
})
