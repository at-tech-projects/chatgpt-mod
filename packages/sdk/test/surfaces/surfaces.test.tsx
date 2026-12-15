import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  Anchors,
  definePlugin,
  defineSetting,
  mount,
  Settings,
  Sidebar,
  type SidebarTree,
  Slots,
  useSetting,
  useSidebarFilter,
  visibility,
} from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Schema } from "effect"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const tree: SidebarTree = {
  project: { id: "p1", name: "Alpha" },
  chats: [
    { id: "c1", title: "Fix login" },
    { id: "c2", title: "Docs" },
  ],
}

test("a project stays visible while one of its chats matches", () => {
  const docs = visibility(tree, [(entry) => entry.kind === "chat" && entry.chat.title === "Docs"])
  expect(docs).toEqual({ project: true, chats: [false, true] })
  expect(visibility(tree, [(entry) => entry.kind === "project"])).toEqual({
    project: true,
    chats: [true, true],
  })
  expect(visibility(tree, [() => false])).toEqual({ project: false, chats: [false, false] })
  expect(visibility(tree, [])).toEqual({ project: true, chats: [true, true] })
})

const Count = defineSetting("count", Schema.Int, 0)
const onlyProjects = (entry: { readonly kind: string }) => entry.kind === "project"

const Broken = () => {
  useSetting(Count)
  return null
}

const Widget = () => {
  const [count, setCount] = useSetting(Count)
  useSidebarFilter(count > 0 ? onlyProjects : null)
  return (
    <button
      type="button"
      onClick={() => {
        setCount(count + 1)
      }}
    >
      {`count ${count}`}
    </button>
  )
}

const widget = definePlugin({
  id: "widget",
  inject: [Slots, Sidebar, Settings],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Sidebar.ProjectsHeader, Widget),
})

test("mounted components reach the plugin's settings and sidebar services", async () => {
  const core = testCore({ sidebar: [tree] })
  const { statuses, close } = await core.start(widget)
  expect(statuses[0]?.state).toBe("active")
  const button = core.anchor("sidebar.projects-header")?.querySelector("button")
  expect(button?.textContent).toBe("count 0")
  act(() => {
    button?.click()
  })
  expect(button?.textContent).toBe("count 1")
  expect(core.stored.get("widget/count")).toBe("1")
  expect(core.visibleSidebar()).toEqual(["Alpha", "Fix login", "Docs"])
  await close()
  expect(core.anchor("sidebar.projects-header")).toBeNull()
})

test("mounting on an unsupported anchor degrades without failing the plugin", async () => {
  const core = testCore({ unsupported: ["sidebar.projects-header"] })
  const { statuses, close } = await core.start(widget)
  expect(statuses[0]?.state).toBe("active")
  expect(core.anchor("sidebar.projects-header")).toBeNull()
  await close()
})

test("a component that crashes renders nothing and does not break the plugin", async () => {
  const broken = definePlugin({
    id: "broken",
    inject: [Slots],
    config: Schema.Struct({}),
    setup: () => mount(Anchors.Sidebar.ProjectsHeader, Broken),
  })
  const core = testCore()
  const { statuses, close } = await core.start(broken, widget)
  expect(statuses.map((status) => status.state)).toEqual(["active", "active"])
  const [shared, ...others] = core.anchors("sidebar.projects-header")
  expect(others).toEqual([])
  const mounted = [...(shared?.children ?? [])]
  expect(mounted.map((element) => element.textContent)).toEqual(["", "count 0"])
  await close()
})
