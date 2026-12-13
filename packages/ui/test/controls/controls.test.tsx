import { expect, test } from "bun:test"

import { Checkbox, SegmentedControl, Switch, Tabs } from "@chatgpt-mod/ui"
import { render } from "@testing-library/react"

import { useDom, user } from "../dom.ts"

useDom()

test("a switch toggles with click and Space and reports its state", async () => {
  const changes: Array<boolean> = []
  const view = render(
    <Switch
      aria-label="Full access"
      onCheckedChange={(on) => {
        changes.push(on)
      }}
    />,
  )
  const toggle = view.getByRole("switch", { name: "Full access" })
  expect(toggle.getAttribute("aria-checked")).toBe("false")
  const u = user()
  await u.click(toggle)
  expect(toggle.getAttribute("aria-checked")).toBe("true")
  await u.keyboard(" ")
  expect(toggle.getAttribute("aria-checked")).toBe("false")
  expect(changes).toEqual([true, false])
})

test("a controlled switch follows its value; a disabled one ignores clicks", async () => {
  const view = render(
    <>
      <Switch aria-label="Locked" checked disabled />
      <Switch checked>Visible label</Switch>
    </>,
  )
  const locked = view.getByRole("switch", { name: "Locked" })
  await user().click(locked)
  expect(locked.getAttribute("aria-checked")).toBe("true")
  expect(view.getByRole("switch", { name: "Visible label" })).toBeDefined()
})

test("a checkbox toggles, carries its description and supports the mixed state", async () => {
  const changes: Array<boolean> = []
  const view = render(
    <>
      <Checkbox
        description="Also sent by e-mail"
        onCheckedChange={(on) => {
          changes.push(on)
        }}
      >
        Notify me
      </Checkbox>
      <Checkbox indeterminate aria-label="Select all" />
    </>,
  )
  const box = view.getByRole("checkbox", { name: "Notify me" })
  await user().click(box)
  expect(changes).toEqual([true])
  expect(view.getByText("Also sent by e-mail").id).toBe(box.getAttribute("aria-describedby") ?? "")
  const all = view.getByRole("checkbox", { name: "Select all" })
  expect(all instanceof HTMLInputElement && all.indeterminate).toBe(true)
})

test("a segmented control is a radio group with a roving tab stop driven by arrows", async () => {
  const changes: Array<string> = []
  const view = render(
    <SegmentedControl
      label="Appearance"
      defaultValue="system"
      onChange={(value) => {
        changes.push(value)
      }}
      options={[
        { value: "light", label: "Light" },
        { value: "dark", label: "Dark" },
        { value: "system", label: "System" },
      ]}
    />,
  )
  const system = view.getByRole("radio", { name: "System" })
  expect(system.getAttribute("aria-checked")).toBe("true")
  expect(view.getByRole("radio", { name: "Light" }).tabIndex).toBe(-1)
  system.focus()
  await user().keyboard("{ArrowRight}")
  const light = view.getByRole("radio", { name: "Light" })
  expect(document.activeElement).toBe(light)
  expect(light.getAttribute("aria-checked")).toBe("true")
  expect(light.tabIndex).toBe(0)
  expect(changes).toEqual(["light"])
})

test("tabs switch panels with clicks and arrow keys", async () => {
  const view = render(
    <Tabs
      label="Preview sections"
      items={[
        { value: "tokens", label: "Tokens", content: "Token table" },
        { value: "icons", label: "Icons", content: "Icon grid" },
      ]}
    />,
  )
  expect(view.getByRole("tabpanel").textContent).toBe("Token table")
  const u = user()
  await u.click(view.getByRole("tab", { name: "Icons" }))
  const panel = view.getByRole("tabpanel", { name: "Icons" })
  expect(panel.textContent).toBe("Icon grid")
  await u.keyboard("{ArrowLeft}")
  expect(document.activeElement).toBe(view.getByRole("tab", { name: "Tokens" }))
  expect(view.getByRole("tabpanel").textContent).toBe("Token table")
})
