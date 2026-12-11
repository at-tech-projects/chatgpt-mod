import { expect, test } from "bun:test"

import { Button, Icon, KitHost, type NativeButtonHost } from "@chatgpt-mod/ui"
import { act, render } from "@testing-library/react"

import { useDom, user } from "./dom.ts"

useDom()

const noop = () => {
  // replaced by the host's restore function
}

/** A host button drawn with plain DOM, standing in for the app's own component. */
const fakeHost = (log: Array<string>): NativeButtonHost => ({
  mount: (container) => {
    const button = container.ownerDocument.createElement("button")
    container.append(button)
    return {
      render: (props) => {
        button.textContent = props.text
        button.dataset["host"] = `${props.color}/${props.variant}/${props.size}`
        const onClick: unknown = props.dom["onClick"]
        button.addEventListener("click", () => {
          log.push("click")
          if (typeof onClick === "function") Reflect.apply(onClick, undefined, [])
        })
      },
      unmount: () => {
        log.push("unmount")
        button.remove()
      },
    }
  },
})

test("the host can draw registry icons with its own glyphs, and restore the kit's", () => {
  const view = render(<Icon name="search" label="Search" />)
  const kitPath = view.container.querySelector("path")?.getAttribute("d")
  let restore: () => void = noop
  act(() => {
    restore = KitHost.provideIconGlyphs({
      search: { paths: ["M1 1h14v14H1Z"], viewBox: "0 0 16 16", filled: true, fillRule: "evenodd" },
    })
  })
  const svg = view.getByRole("img", { name: "Search" })
  expect(svg.getAttribute("viewBox")).toBe("0 0 16 16")
  expect(svg.getAttribute("fill")).toBe("currentColor")
  expect(svg.querySelector("path")?.getAttribute("d")).toBe("M1 1h14v14H1Z")
  act(() => {
    restore()
  })
  expect(view.container.querySelector("path")?.getAttribute("d")).toBe(kitPath)
})

test("text buttons render through the host button; others and the fallback stay the kit's", async () => {
  const log: Array<string> = []
  let restore: () => void = noop
  act(() => {
    restore = KitHost.provideNativeButton(fakeHost(log))
  })
  const clicks: Array<string> = []
  const view = render(
    <>
      <Button
        color="primary"
        variant="solid"
        onClick={() => {
          clicks.push("save")
        }}
      >
        Save
      </Button>
      <Button icon="plus">Add</Button>
    </>,
  )
  const save = view.getByRole("button", { name: "Save" })
  expect(save.dataset["host"]).toBe("primary/solid/md")
  await user().click(save)
  expect(clicks).toEqual(["save"])
  expect(view.getByRole("button", { name: "Add" }).classList.contains("cgm-button")).toBe(true)
  act(() => {
    restore()
  })
  expect(log).toContain("unmount")
  expect(view.getByRole("button", { name: "Save" }).classList.contains("cgm-button")).toBe(true)
})
