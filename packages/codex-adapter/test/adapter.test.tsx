import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { diagnoseAnchors, makeCodexAdapter } from "@chatgpt-mod/codex-adapter"
import { makeHost, type Plugin } from "@chatgpt-mod/runtime"
import {
  Anchors,
  definePlugin,
  mount,
  type MountResult,
  Settings,
  Sidebar,
  Slots,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, waitFor } from "@testing-library/react"
import { Effect, Exit, Schema, Scope } from "effect"

const VERIFIED = "26.1201.41126"
const codexAdapter = makeCodexAdapter({ bridge: undefined, windowPanel: null })
let fixture = ""

beforeAll(async () => {
  GlobalRegistrator.register()
  fixture = await Bun.file(new URL("fixtures/sidebar-26.1201.html", import.meta.url)).text()
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
  localStorage.clear()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const start = async (appVersion: string, ...plugins: ReadonlyArray<Plugin>) => {
  document.body.innerHTML = fixture
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  const statuses = await act(() =>
    Effect.runPromise(
      Effect.forEach([codexAdapter, ...plugins], (plugin) =>
        host.load(plugin, plugin === codexAdapter ? { appVersion, settings: {} } : {}),
      ),
    ),
  )
  const close = () => act(() => Effect.runPromise(Scope.close(scope, Exit.void)))
  return { statuses, host, close }
}

/** What React does when the sidebar re-renders: the list is replaced by new nodes. */
const rerenderSidebar = () => {
  const section = document.querySelector("#projects")
  const list = document.querySelector("#project-list")
  if (section === null || list === null) throw new Error("fixture changed")
  section.replaceChildren(list.cloneNode(true))
}

const hidden = () =>
  [...document.querySelectorAll("[data-chatgpt-mod-hidden]")].map(
    (element) =>
      element.getAttribute("aria-label") ?? element.textContent.trim().split("\n")[0]?.trim(),
  )

const anchorHost = () => document.querySelector("#project-list")?.previousElementSibling

const Badge = () => <strong>filter here</strong>

const mounted: Array<MountResult> = []
const mounter = (anchorId: "projects" | "unknown") =>
  definePlugin({
    id: `mount-${anchorId}`,
    inject: [Slots],
    config: Schema.Struct({}),
    setup: () =>
      mount(
        anchorId === "projects" ? Anchors.Sidebar.ProjectsHeader : { id: "nowhere.unknown" },
        Badge,
      ).pipe(Effect.tap((result) => Effect.sync(() => mounted.push(result)))),
  })

const headerSnapshot = () => ({
  hosts: document.querySelectorAll('[data-chatgpt-mod-anchor="sidebar.projects-header"]').length,
  aboveList: anchorHost()?.textContent ?? null,
})

test("the projects header mounts once, follows re-renders and survives a plugin restart", async () => {
  const plugin = mounter("projects")
  const { statuses, host, close } = await start(VERIFIED, plugin)
  const visible = { hosts: 1, aboveList: "filter here" }
  try {
    expect(statuses.map((status) => status.state)).toEqual(["active", "active"])
    expect(headerSnapshot()).toEqual(visible)
    rerenderSidebar()
    await waitFor(() => {
      expect(headerSnapshot()).toEqual(visible)
    })
    await act(() => Effect.runPromise(host.unload(plugin.id)))
    expect(headerSnapshot()).toEqual({ hosts: 0, aboveList: null })
    await act(() => Effect.runPromise(host.load(plugin, {})))
    expect(headerSnapshot()).toEqual(visible)
  } finally {
    await close()
  }
  expect(document.querySelector("[data-chatgpt-mod-anchor]")).toBeNull()
})

test("an anchor unknown to the build degrades to Unsupported without failing the plugin", async () => {
  mounted.length = 0
  const { statuses, close } = await start(VERIFIED, mounter("unknown"))
  expect(statuses[1]?.state).toBe("active")
  expect(mounted[0]?._tag).toBe("Unsupported")
  await close()
})

const filtering = (needle: string) =>
  definePlugin({
    id: "filtering",
    inject: [Sidebar],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const sidebar = yield* Sidebar
        yield* sidebar.addFilter((entry) =>
          (entry.kind === "project" ? entry.project.name : entry.chat.title)
            .toLowerCase()
            .includes(needle),
        )
      }),
  })

test("sidebar filters hide entries, follow re-renders and are removed on unload", async () => {
  const { host, close } = await start(VERIFIED, filtering("docs"))
  expect(hidden()).toEqual(["Fix login bug", "Cloud Bêta", "Plan release"])
  rerenderSidebar()
  await waitFor(() => {
    expect(hidden()).toEqual(["Fix login bug", "Cloud Bêta", "Plan release"])
  })
  await act(() => Effect.runPromise(host.unload("filtering")))
  expect(hidden()).toEqual([])
  await close()
})

test("cloud projects without aria-label are matched by their visible name", async () => {
  const { close } = await start(VERIFIED, filtering("bêta"))
  expect(hidden()).toEqual(["Alpha", "Fix login bug", "Write docs"])
  await close()
})

test("diagnostics report anchor support for verified and unknown builds", async () => {
  document.body.innerHTML = fixture
  const ids = [Anchors.Sidebar.ProjectsHeader.id, Anchors.Composer.Toolbar.id]
  expect(diagnoseAnchors(document, VERIFIED, ids)).toEqual({
    appVersion: VERIFIED,
    profile: "26.1201",
    exact: true,
    anchors: [
      { anchor: "sidebar.projects-header", status: "resolved", instances: 1 },
      { anchor: "composer.toolbar", status: "unresolved", instances: 0 },
    ],
  })
  document.body.replaceChildren()
  const unknown = diagnoseAnchors(document, "99.0.1", ids)
  expect(unknown.exact).toBe(false)
  expect(unknown.anchors[0]?.status).toBe("unresolved")
  const { statuses, close } = await start("99.0.1")
  expect(statuses[0]?.state).toBe("active")
  await close()
})

test("without the preload bridge, settings fall back to localStorage and notify subscribers", async () => {
  const notified: Array<string> = []
  const settingsUser = definePlugin({
    id: "settings-user",
    inject: [Settings],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        const settings = yield* Settings
        settings.subscribe(() => {
          notified.push("change")
        })
        settings.write("settings-user", "query", '"abc"')
        notified.push(settings.read("settings-user", "query") ?? "missing")
      }),
  })
  const { close } = await start(VERIFIED, settingsUser)
  expect(notified).toEqual(["change", '"abc"'])
  expect(localStorage.getItem("chatgpt-mod:settings-user:query")).toBe('"abc"')
  await close()
})
