import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { Button, Icon } from "@chatgpt-mod/ui"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, render } from "@testing-library/react"
import * as React from "react"
import * as ReactDom from "react-dom"
import * as ReactDomClient from "react-dom/client"

import { appContext } from "../../src/codex-react/fiber.ts"
import { setFakeModules } from "../fixtures/fake-app-runtime.ts"
import { startCore } from "../harness.ts"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
  setFakeModules(null)
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const SEARCH = "M2 2h12v12H2Z"

/** The app's icon renderer receives the icon's "preset" (its name) and the svg props. */
const IconImpl = ({
  preset,
}: {
  readonly preset: { readonly name: string }
  readonly svgProps: object
}) => (
  <svg viewBox="0 0 16 16">
    <path d={preset.name.startsWith("magnifying") ? SEARCH : "M0 0h1v1H0Z"} fill="currentColor" />
  </svg>
)
const iconLibrary = Object.fromEntries(
  ["magnifying-glass-lg-light-20", ...Array.from({ length: 120 }, (_, i) => `filler-${i}`)].map(
    (name, index) => [
      `i${index}`,
      (props: object) => <IconImpl preset={{ name }} svgProps={props} />,
    ],
  ),
)

interface AppButtonProps {
  readonly color?: string
  readonly variant?: string
  readonly size?: string
  readonly pill?: boolean
  readonly children?: React.ReactNode
  readonly onClick?: () => void
}

/** The app's Button: pill unless told otherwise, like Codex 26.1201. */
const AppButton = ({
  color = "primary",
  variant = "solid",
  size = "xs",
  pill = true,
  children,
  onClick,
}: AppButtonProps) => (
  <button
    type="button"
    data-app-button=""
    data-color={color}
    data-variant={variant}
    data-size={size}
    data-pill={pill ? "" : undefined}
    onClick={onClick}
  >
    {children}
  </button>
)

const Router = React.createContext<unknown>(null)

/** A running "app": its React tree on screen and its bundler cache behind a module script. */
const startApp = () => {
  setFakeModules({
    r1: { exports: React },
    r2: { exports: ReactDomClient },
    r3: { exports: ReactDom },
    icons: { exports: iconLibrary },
  })
  const file = `${import.meta.dir}/../fixtures/fake-app-runtime.ts`
  const script = document.createElement("script")
  script.setAttribute("type", "module")
  script.setAttribute("src", Bun.pathToFileURL(file).href)
  document.head.append(script)
  const shell = document.createElement("div")
  document.body.append(shell)
  const router = { navigate: () => Promise.resolve(), state: { location: { pathname: "/" } } }
  act(() => {
    ReactDomClient.createRoot(shell).render(
      <Router value={{ router }}>
        <AppButton color="secondary" variant="ghost" size="md">
          Sidebar
        </AppButton>
      </Router>,
    )
  })
}

const reportOf = (reports: Map<string, unknown>) => reports.get("codexUi")

test("the Mods page can return home when a plugin button precedes the app's router", () => {
  const view = render(
    <button type="button" data-color="primary">
      Mods
    </button>,
  )
  expect(appContext(document, "button[data-color]")).toBeNull()
  startApp()
  expect(document.querySelector("button[data-color]")).toBe(view.getByText("Mods"))
  expect(appContext(document, "button[data-color]")?.router.path()).toBe("/")
  view.unmount()
})

test("the core draws kit icons with the app's glyphs and adopts its button shape", async () => {
  startApp()
  const reports = new Map<string, unknown>()
  const core = await startCore([], {
    report: (key, value) => {
      reports.set(key, value)
    },
  })
  expect(reportOf(reports)).toMatchObject({ glyphs: 1, buttonPill: true, nativeButton: "off" })
  const view = render(
    <>
      <Icon name="search" label="Search" />
      <Icon name="folder" label="Folder" />
      <Button>Save</Button>
    </>,
  )
  const search = view.getByRole("img", { name: "Search" })
  expect(search.querySelector("path")?.getAttribute("d")).toBe(SEARCH)
  expect(search.getAttribute("viewBox")).toBe("0 0 16 16")
  expect(view.getByRole("img", { name: "Folder" }).getAttribute("fill")).toBe("none")
  expect(view.getByRole("button", { name: "Save" }).dataset["pill"]).toBe("")
  await core.close()
  expect(
    view.getByRole("img", { name: "Search" }).querySelector("path")?.getAttribute("d"),
  ).not.toBe(SEARCH)
  expect(view.getByRole("button", { name: "Save" }).dataset["pill"]).toBeUndefined()
})

test("opt-in native buttons are the app's Button, and clicks reach the kit's handler", async () => {
  startApp()
  const reports = new Map<string, unknown>()
  const core = await startCore([], {
    report: (key, value) => {
      reports.set(key, value)
    },
    core: { nativeComponents: ["button"] },
  })
  expect(reportOf(reports)).toMatchObject({ nativeButton: "active" })
  const clicks: Array<string> = []
  const view = render(
    <Button
      color="danger"
      variant="soft"
      onClick={() => {
        clicks.push("delete")
      }}
    >
      Delete
    </Button>,
  )
  const button = view.getByRole("button", { name: "Delete" })
  expect(button.dataset["appButton"]).toBe("")
  expect(button.dataset["color"]).toBe("danger")
  act(() => {
    button.click()
  })
  expect(clicks).toEqual(["delete"])
  await core.close()
})

test("without the app's React the kit keeps its own glyphs, shape and buttons", async () => {
  const reports = new Map<string, unknown>()
  const core = await startCore([], {
    report: (key, value) => {
      reports.set(key, value)
    },
    core: { nativeComponents: ["button"] },
  })
  expect(reportOf(reports)).toMatchObject({ glyphs: 0, buttonPill: null, nativeButton: "pending" })
  const view = render(<Button>Save</Button>)
  const button = view.getByRole("button", { name: "Save" })
  expect(button.classList.contains("cgm-button")).toBe(true)
  expect(button.dataset["pill"]).toBeUndefined()
  await core.close()
})
