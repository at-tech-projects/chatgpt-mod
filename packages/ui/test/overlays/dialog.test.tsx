import { expect, test } from "bun:test"

import { Button, Dialog, Sheet } from "@chatgpt-mod/ui"
import { act, fireEvent, render } from "@testing-library/react"
import { useState } from "react"

import { useDom, user } from "../dom.ts"

useDom()

const Harness = ({
  sheet = false,
  dismissible = true,
  modal = true,
}: {
  readonly sheet?: boolean
  readonly dismissible?: boolean
  readonly modal?: boolean
}) => {
  const [open, setOpen] = useState(false)
  const Frame = sheet ? Sheet : Dialog
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true)
        }}
      >
        Open
      </Button>
      <Frame
        open={open}
        onOpenChange={setOpen}
        title="Rename project"
        description="Only the display name changes."
        dismissible={dismissible}
        modal={modal}
        footer={
          <Button
            onClick={() => {
              setOpen(false)
            }}
          >
            Done
          </Button>
        }
      >
        Body text
      </Frame>
    </>
  )
}

test("a dialog is labelled by its title and description and closes with Escape, giving focus back", async () => {
  const view = render(<Harness />)
  const opener = view.getByRole("button", { name: "Open" })
  const u = user()
  await u.click(opener)
  const dialog = view.getByRole("dialog", { name: "Rename project" })
  expect(dialog.getAttribute("aria-describedby")).toBe(
    view.getByText("Only the display name changes.").id,
  )
  expect(dialog instanceof HTMLDialogElement && dialog.open).toBe(true)
  fireEvent.keyDown(dialog, { key: "Escape" })
  expect(dialog instanceof HTMLDialogElement && dialog.open).toBe(false)
  expect(document.activeElement).toBe(opener)
})

test("the close button and the footer actions close a sheet", async () => {
  const view = render(<Harness sheet />)
  const u = user()
  await u.click(view.getByRole("button", { name: "Open" }))
  await u.click(view.getByRole("button", { name: "Close" }))
  expect(view.queryByText("Body text")).toBeNull()
  await u.click(view.getByRole("button", { name: "Open" }))
  await u.click(view.getByRole("button", { name: "Done" }))
  expect(view.queryByText("Body text")).toBeNull()
})

test("a non-dismissible dialog ignores Escape and has no close button", async () => {
  const view = render(<Harness dismissible={false} />)
  await user().click(view.getByRole("button", { name: "Open" }))
  const dialog = view.getByRole("dialog", { name: "Rename project" })
  act(() => {
    fireEvent.keyDown(dialog, { key: "Escape" })
  })
  expect(view.getByText("Body text")).toBeDefined()
  expect(view.queryByRole("button", { name: "Close" })).toBeNull()
})

test("a non-modal sheet leaves the page interactive and still closes with Escape", async () => {
  const view = render(<Harness sheet modal={false} />)
  await user().click(view.getByRole("button", { name: "Open" }))
  const dialog = view.getByRole("dialog", { name: "Rename project" })
  expect(dialog instanceof HTMLDialogElement && dialog.open).toBe(true)
  expect(dialog.matches(":modal")).toBe(false)
  fireEvent.keyDown(dialog, { key: "Escape" })
  expect(view.queryByText("Body text")).toBeNull()
})
