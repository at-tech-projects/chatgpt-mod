import { expect, test } from "bun:test"

import { Button, ContextMenu, Menu, MenuItem, MenuSeparator, Select } from "@chatgpt-mod/ui"
import { fireEvent, render } from "@testing-library/react"
import { useState } from "react"

import { useDom, user } from "../dom.ts"

useDom()

const renderMenu = (selected: Array<string>) =>
  render(
    <Menu trigger={<Button>Options</Button>} label="Project options">
      <MenuItem
        icon="pencil"
        shortcut="mod+e"
        onSelect={() => {
          selected.push("rename")
        }}
      >
        Rename
      </MenuItem>
      <MenuItem
        disabled
        onSelect={() => {
          selected.push("move")
        }}
      >
        Move
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        tone="danger"
        onSelect={() => {
          selected.push("delete")
        }}
      >
        Delete
      </MenuItem>
    </Menu>,
  )

test("a menu opens from its trigger with focus on the first item and closes on selection", async () => {
  const selected: Array<string> = []
  const view = renderMenu(selected)
  const trigger = view.getByRole("button", { name: "Options" })
  expect(trigger.getAttribute("aria-haspopup")).toBe("menu")
  expect(trigger.getAttribute("aria-expanded")).toBe("false")
  const u = user()
  await u.click(trigger)
  const menu = view.getByRole("menu", { name: "Project options" })
  expect(trigger.getAttribute("aria-expanded")).toBe("true")
  expect(document.activeElement?.textContent).toContain("Rename")
  expect(view.getByRole("menuitem", { name: /Rename/u }).textContent).toContain("Ctrl+E")
  await u.keyboard("{ArrowDown}")
  expect(document.activeElement?.textContent).toBe("Delete")
  await u.keyboard("{Enter}")
  expect(selected).toEqual(["delete"])
  expect(menu.hidden).toBe(true)
  expect(document.activeElement).toBe(trigger)
})

test("menu keyboard: ArrowUp opens on the last item, typeahead, Escape returns focus", async () => {
  const selected: Array<string> = []
  const view = renderMenu(selected)
  const trigger = view.getByRole("button", { name: "Options" })
  trigger.focus()
  const u = user()
  await u.keyboard("{ArrowUp}")
  expect(document.activeElement?.textContent).toBe("Delete")
  await u.keyboard("r")
  expect(document.activeElement?.textContent).toContain("Rename")
  await u.keyboard("{Escape}")
  expect(view.getByRole("menu", { hidden: true }).hidden).toBe(true)
  expect(document.activeElement).toBe(trigger)
  expect(selected).toEqual([])
})

test("a menu closes when clicking outside", async () => {
  const view = renderMenu([])
  const u = user()
  await u.click(view.getByRole("button", { name: "Options" }))
  expect(view.getByRole("menu").hidden).toBe(false)
  await u.click(document.body)
  expect(view.getByRole("menu", { hidden: true }).hidden).toBe(true)
})

test("a context menu opens on right click and with Shift+F10, and runs the chosen item", async () => {
  const selected: Array<string> = []
  const view = render(
    <ContextMenu
      label="Chat"
      menu={
        <MenuItem
          onSelect={() => {
            selected.push("pin")
          }}
        >
          Pin
        </MenuItem>
      }
    >
      <Button>Chat title</Button>
      <Button>Previous focus</Button>
    </ContextMenu>,
  )
  const target = view.getByRole("button", { name: "Chat title" })
  const previous = view.getByRole("button", { name: "Previous focus" })
  previous.focus()
  fireEvent.contextMenu(target, { clientX: 40, clientY: 50 })
  const menu = view.getByRole("menu", { name: "Chat" })
  expect(menu.hidden).toBe(false)
  expect(menu.style.left).toBe("40px")
  expect(menu.style.top).toBe("50px")
  const u = user()
  await u.keyboard("{Enter}")
  expect(selected).toEqual(["pin"])
  expect(menu.hidden).toBe(true)
  expect(document.activeElement).toBe(previous)
  target.focus()
  await u.keyboard("{F10}")
  expect(menu.hidden).toBe(true)
  await u.keyboard("{Shift>}{F10}{/Shift}")
  expect(document.activeElement).toBe(view.getByRole("menuitem", { name: "Pin" }))
  await u.keyboard("{Escape}")
  expect(menu.hidden).toBe(true)
  expect(document.activeElement).toBe(target)
  await u.keyboard("{ContextMenu}")
  expect(document.activeElement).toBe(view.getByRole("menuitem", { name: "Pin" }))
})

const MenuWithCheckbox = ({ kind }: { readonly kind: "anchored" | "at a point" }) => {
  const [checked, setChecked] = useState(false)
  const items = (
    <>
      <MenuItem>Rename</MenuItem>
      <MenuItem
        checked={checked}
        keepOpen
        onSelect={() => {
          setChecked(!checked)
        }}
      >
        Pin
      </MenuItem>
      <button type="button" role="menuitemradio" aria-checked="false" tabIndex={-1}>
        Recent
      </button>
    </>
  )
  const trigger = <Button>Options</Button>
  return kind === "anchored" ? (
    <Menu trigger={trigger}>{items}</Menu>
  ) : (
    <ContextMenu menu={items}>{trigger}</ContextMenu>
  )
}

test.each(["anchored", "at a point"] as const)(
  "a menu %s navigates its own item roles and keeps a toggled checkbox focused",
  async (kind) => {
    const view = render(<MenuWithCheckbox kind={kind} />)
    const trigger = view.getByRole("button", { name: "Options" })
    trigger.focus()
    const u = user()
    await u.keyboard(kind === "anchored" ? "{ArrowDown}" : "{Shift>}{F10}{/Shift}")
    const first = view.getByRole("menuitem", { name: "Rename" })
    const checkbox = view.getByRole("menuitemcheckbox", { name: "Pin" })
    expect(document.activeElement).toBe(first)
    await u.keyboard("{ArrowDown}")
    expect(document.activeElement).toBe(checkbox)
    expect(checkbox.getAttribute("aria-checked")).toBe("false")
    await u.keyboard("{Enter}")
    expect(checkbox.getAttribute("aria-checked")).toBe("true")
    expect(document.activeElement).toBe(checkbox)
    await u.keyboard("{End}")
    expect(document.activeElement).toBe(
      kind === "anchored" ? checkbox : view.getByRole("menuitemradio", { name: "Recent" }),
    )
    await u.keyboard("{ArrowDown}")
    expect(document.activeElement).toBe(first)
    await u.keyboard("{Escape}")
    expect(view.getByRole("menu", { hidden: true }).hidden).toBe(true)
    expect(document.activeElement).toBe(trigger)
  },
)

test.each(["anchored", "at a point"] as const)(
  "Tab closes a menu %s without cancelling native navigation or restoring focus",
  async (kind) => {
    const view = render(<MenuWithCheckbox kind={kind} />)
    const trigger = view.getByRole("button", { name: "Options" })
    trigger.focus()
    const u = user()
    await u.keyboard(kind === "anchored" ? "{ArrowDown}" : "{Shift>}{F10}{/Shift}")
    const item = view.getByRole("menuitem", { name: "Rename" })
    expect(document.activeElement).toBe(item)
    expect(fireEvent.keyDown(item, { key: "Tab" })).toBe(true)
    expect(view.getByRole("menu", { hidden: true }).hidden).toBe(true)
    expect(document.activeElement === trigger).toBe(false)
  },
)

test("a select shows its value, opens on the selected option and picks with the keyboard", async () => {
  const changes: Array<string> = []
  const view = render(
    <Select
      label="Shell"
      defaultValue="pwsh"
      onChange={(value) => {
        changes.push(value)
      }}
      options={[
        { value: "cmd", label: "Command Prompt" },
        { value: "pwsh", label: "PowerShell" },
        { value: "bash", label: "Git Bash", disabled: true },
        { value: "wsl", label: "WSL" },
      ]}
    />,
  )
  const combobox = view.getByRole("combobox", { name: "Shell" })
  expect(combobox.textContent).toBe("PowerShell")
  expect(combobox.getAttribute("aria-haspopup")).toBe("listbox")
  const u = user()
  await u.click(combobox)
  expect(view.getByRole("option", { name: "PowerShell" }).getAttribute("aria-selected")).toBe(
    "true",
  )
  expect(document.activeElement?.textContent).toBe("PowerShell")
  await u.keyboard("{ArrowDown}{Enter}")
  expect(changes).toEqual(["wsl"])
  expect(combobox.textContent).toBe("WSL")
  expect(document.activeElement).toBe(combobox)
})

test("a select without value shows its placeholder", () => {
  const view = render(
    <Select label="Model" placeholder="Choose…" options={[{ value: "a", label: "A" }]} />,
  )
  expect(view.getByRole("combobox", { name: "Model" }).textContent).toBe("Choose…")
})
