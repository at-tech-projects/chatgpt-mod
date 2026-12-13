import { expect, test } from "bun:test"

import {
  Badge,
  Icon,
  iconNames,
  Kbd,
  ListRow,
  SectionHeader,
  SettingsRow,
  SettingsSection,
  Spinner,
  Switch,
  toast,
  Toaster,
} from "@chatgpt-mod/ui"
import { act, render } from "@testing-library/react"

import { useDom, user } from "../dom.ts"

useDom()

test("keyboard keys use the platform names", () => {
  const view = render(<Kbd keys="mod+shift+f" />)
  expect(view.container.querySelectorAll("kbd")).toHaveLength(3)
  expect(view.getByLabelText("Ctrl+Shift+F")).toBeDefined()
})

test("icons are decorative unless labelled; every registry name renders a glyph", () => {
  const view = render(
    <>
      <Icon name="search" />
      <Icon name="warning" label="Warning" />
    </>,
  )
  expect(view.getAllByRole("img")).toHaveLength(1)
  expect(view.getByRole("img", { name: "Warning" })).toBeDefined()
  const all = render(
    <>
      {iconNames.map((name) => (
        <Icon key={name} name={name} />
      ))}
    </>,
  )
  expect(all.container.querySelectorAll("svg path").length).toBeGreaterThanOrEqual(iconNames.length)
})

test("a badge and a labelled spinner expose their text and status", () => {
  const view = render(
    <>
      <Badge color="success">Active</Badge>
      <Spinner label="Loading plugins" />
    </>,
  )
  expect(view.getByText("Active").dataset["color"]).toBe("success")
  expect(view.getByRole("status", { name: "Loading plugins" })).toBeDefined()
})

test("list rows: the selected one is current, clicks reach the handler, actions stay separate", async () => {
  const opened: Array<string> = []
  const view = render(
    <>
      <ListRow
        label="General"
        icon="settings"
        selected
        onClick={() => {
          opened.push("general")
        }}
      />
      <ListRow
        label="Theme"
        emphasis
        meta="3"
        onClick={() => {
          opened.push("theme")
        }}
        actions={<button type="button">Pin theme</button>}
      />
    </>,
  )
  expect(view.getByRole("button", { name: "General" }).getAttribute("aria-current")).toBe("true")
  const heading = view.getByRole("button", { name: /Theme/u })
  expect(heading.dataset["emphasis"]).toBe("")
  expect(heading.hasAttribute("aria-current")).toBe(false)
  await user().click(view.getByRole("button", { name: /Theme/u }))
  await user().click(view.getByRole("button", { name: "Pin theme" }))
  expect(opened).toEqual(["theme"])
})

test("a collapsible section header is a disclosure button", async () => {
  const toggles: Array<boolean> = []
  const view = render(
    <SectionHeader
      title="Projects"
      expanded
      onExpandedChange={(open) => {
        toggles.push(open)
      }}
      controls="list"
    />,
  )
  const button = view.getByRole("button", { name: "Projects" })
  expect(button.getAttribute("aria-expanded")).toBe("true")
  await user().click(button)
  expect(toggles).toEqual([false])
})

test("a settings row labels and describes its control", () => {
  const view = render(
    <SettingsSection title="General">
      <SettingsRow
        label="Open in full view"
        description="Content tabs open in full view in new chats"
        control={(ids) => (
          <Switch aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId} />
        )}
      />
    </SettingsSection>,
  )
  const control = view.getByRole("switch", { name: "Open in full view" })
  expect(control.getAttribute("aria-describedby")).toBe(
    view.getByText("Content tabs open in full view in new chats").id,
  )
  expect(view.getByRole("region", { name: "General" })).toBeDefined()
})

test("toasts appear in the toaster as status messages until dismissed", async () => {
  const view = render(<Toaster />)
  // A hidden element has no accessible name: look the region up by role only.
  const region = view.getByRole("region", { hidden: true })
  expect(region.hidden).toBe(true)
  act(() => {
    toast.show({ title: "Plugin reloaded", description: "design-preview", tone: "success" })
  })
  expect(region.hidden).toBe(false)
  expect(view.getByRole("region", { name: "Notifications" })).toBe(region)
  expect(view.getByRole("status").textContent).toContain("Plugin reloaded")
  await user().click(view.getByRole("button", { name: "Dismiss" }))
  expect(view.queryByRole("status")).toBeNull()
  expect(region.hidden).toBe(true)
})
