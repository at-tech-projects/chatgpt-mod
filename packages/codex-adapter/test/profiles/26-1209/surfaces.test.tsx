import { afterAll, afterEach, beforeEach, expect, test } from "bun:test"

import { makeHost } from "@chatgpt-mod/runtime"
import {
  Anchors,
  definePlugin,
  mount,
  replaceSurface,
  type SessionSurfaceProps,
  SessionSurfaces,
  Slots,
  useSessionSurface,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Exit, Schema, Scope } from "effect"

import { selectProfile } from "../../../src/profiles.ts"

GlobalRegistrator.register()
const { act, fireEvent, waitFor, within } = await import("@testing-library/react")
const { makeCodexAdapter } = await import("@chatgpt-mod/codex-adapter")
const { fixture } = await import("../../harness.ts")
const version = "26.1209.22210"
const { profile } = selectProfile(version)
const page = await fixture("26-1209/codex.html")

const element = (selector: string) => {
  const match = document.querySelector<HTMLElement>(selector)
  if (match === null) throw new Error(`Missing fixture element ${selector}`)
  return match
}

const row = () => element("[data-app-action-sidebar-thread-active]")
const response = () => element("[data-response-update-thread]")
const layout = () => element('[data-composer-layout="multiline"]')
const resolve = (chatId = "alpha") => profile.sessionSurfaces.agent?.(document, chatId)
const show = (chatId: string) => {
  row().dataset["appActionSidebarThreadId"] = "local:client-new-thread-temporary"
  row().dataset["sidebarArchiveThreadId"] = chatId
  response().dataset["responseUpdateThread"] = chatId
  response().dataset["responseAnnotationConversation"] = chatId
  response().dataset["responseUpdateTurn"] = "turn"
}

beforeEach(() => {
  document.body.innerHTML = page
  show("alpha")
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("plugin navigation follows the native overflow button in its own list", () => {
  const { navigation } = profile.tabs
  const anchor = element(navigation.anchor)
  const overflow = element("nav button[aria-haspopup]")
  expect(anchor.nextElementSibling).toBe(overflow)
  expect([...document.querySelectorAll(navigation.destination)]).toEqual([anchor, overflow])
  overflow.remove()
  expect(document.querySelector(navigation.anchor)).toBeNull()
})

test("only the exact application version selects the new surface", () => {
  expect(selectProfile(version).exact).toBe(true)
  expect(profile.name).toBe(version)
  const previous = selectProfile("26.1201.41126")
  expect(previous.exact).toBe(true)
  expect(previous.profile.name).toBe("26.1201")
  expect(previous.profile.sessionSurfaces.agent?.(document, "alpha")).toBeNull()
  for (const other of ["26.1209", "26.1209.22211", "26.1209.22210.1", "26.1209.2770.0"]) {
    const fallback = selectProfile(other)
    expect(fallback.exact).toBe(false)
    expect(fallback.profile).toBe(previous.profile)
  }
})

test("a confirmed client key and a stable row both resolve the outer composer", () => {
  expect(profile.activeChat(document)).toBe("alpha")
  expect(resolve()).toBe(layout())
  expect(resolve("beta")).toBeNull()
  expect(resolve("client-new-thread-temporary")).toBeNull()
  const input = element("[data-composer-input]")
  const nested = document.createElement("div")
  nested.dataset["composerLayout"] = ""
  input.append(nested)
  expect(resolve()).toBe(layout())
  row().dataset["appActionSidebarThreadId"] = "local:alpha"
  expect(profile.activeChat(document)).toBe("alpha")
  expect(resolve()).toBe(layout())
  row().dataset["appActionSidebarThreadId"] = "local:beta"
  expect(resolve()).toBeNull()
})

test("local row, archive, answer, annotation and turn must independently agree", () => {
  const changes = [
    [row(), "data-app-action-sidebar-thread-host-id", "remote"],
    [row(), "data-app-action-sidebar-thread-kind", "remote"],
    [row(), "data-app-action-sidebar-thread-id", "remote:alpha"],
    [row(), "data-sidebar-archive-thread-id", "beta"],
    [response(), "data-response-update-thread", "beta"],
    [response(), "data-response-annotation-conversation", "beta"],
    [response(), "data-response-update-host", "remote"],
    [response(), "data-response-update-turn", ""],
  ] as const
  for (const [node, attribute, value] of changes) {
    const initial = node.getAttribute(attribute) ?? ""
    node.setAttribute(attribute, value)
    expect(resolve()).toBeNull()
    node.removeAttribute(attribute)
    expect(resolve()).toBeNull()
    node.setAttribute(attribute, initial)
    expect(resolve()).toBe(layout())
  }
  show("client-new-thread-alias")
  expect(resolve("client-new-thread-alias")).toBeNull()
})

test("home, missing structure and an unrelated toolbar never qualify", () => {
  for (const attribute of [
    "data-app-action-timeline-scroll",
    "data-mcp-app-scroll-host",
    "data-rail-chat-transcript",
    "data-virtualized-turn",
    "data-turn-key",
    "data-local-conversation-final-assistant",
    "data-thread-scroll-footer",
    "data-thread-find-composer",
    "data-codex-composer-root",
    "data-composer-placement",
    "data-codex-composer-reference-drop-target",
    "data-composer-body",
    "data-composer-input",
    "contenteditable",
  ]) {
    const node = element(`[${attribute}]`)
    const value = node.getAttribute(attribute) ?? ""
    node.removeAttribute(attribute)
    expect(resolve()).toBeNull()
    node.setAttribute(attribute, value)
    expect(resolve()).toBe(layout())
  }
  const root = element("[data-codex-composer-root]")
  root.dataset["composerPlacement"] = "home"
  expect(resolve()).toBeNull()
  root.dataset["composerPlacement"] = "thread"
  root.append(element("[data-composer-leading-controls]"))
  expect(resolve()).toBeNull()
})

test("a second candidate or replies outside the composer's timeline cannot prove identity", () => {
  for (const node of [
    row(),
    layout(),
    element("[data-app-action-timeline-scroll]"),
    element("[data-codex-composer]"),
    element("[data-thread-scroll-footer]"),
  ]) {
    const copy = node.cloneNode(true)
    node.after(copy)
    expect(resolve()).toBeNull()
    node.nextElementSibling?.remove()
  }
  const turn = element("[data-virtualized-turn]")
  turn.after(turn.cloneNode(true))
  expect(resolve()).toBe(layout())
  response().dataset["responseUpdateThread"] = "beta"
  expect(resolve()).toBeNull()
  response().dataset["responseUpdateThread"] = "alpha"
  expect(resolve()).toBe(layout())
  const other = document.createElement("div")
  other.append(element("[data-rail-chat-transcript]"))
  document.body.append(other)
  expect(resolve()).toBeNull()
})

test("the transcript and composer must be separate branches of the same region", () => {
  const timeline = element("[data-app-action-timeline-scroll]")
  const transcript = element("[data-rail-chat-transcript]")
  const footer = element("[data-thread-scroll-footer]")
  transcript.append(footer)
  expect(resolve()).toBeNull()
  timeline.append(footer)
  expect(resolve()).toBe(layout())
  footer.append(transcript)
  expect(resolve()).toBeNull()
})

test("the archive cannot replace a visible local row or an answer in the transcript", () => {
  row().hidden = true
  expect(resolve()).toBeNull()
  row().hidden = false
  row().dataset["appActionSidebarThreadId"] = "local:client-new-thread:temporary"
  expect(profile.activeChat(document)).toBe("alpha")
  expect(resolve()).toBe(layout())
  show("alpha")
  response().remove()
  expect(resolve()).toBeNull()
  expect(profile.activeChat(document)).toBeNull()
})

const Toggle = () => {
  const { chatId, enabled, enable, status } = useSessionSurface("agent")
  if (enabled) return null
  const open = () => {
    void enable()
  }
  return <button type="button" onClick={open}>{`${chatId ?? "-"} ${status}`}</button>
}

const View = ({ chatId }: SessionSurfaceProps) => {
  const { disable } = useSessionSurface("agent")
  const back = () => {
    void disable()
  }
  return <button type="button" onClick={back}>{`Back ${chatId}`}</button>
}

const plugin = definePlugin({
  id: "composer-test",
  inject: [Slots, SessionSurfaces],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      yield* replaceSurface("agent", View)
      yield* mount(Anchors.Composer.Toolbar, Toggle)
    }),
})

const run = async (appVersion: string, exercise: () => Promise<void>) => {
  const adapter = makeCodexAdapter({ bridge: undefined, windowPanel: null })
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  try {
    await act(() => Effect.runPromise(host.load(adapter, { appVersion, settings: {} })))
    await act(() => Effect.runPromise(host.load(plugin, {})))
    await exercise()
  } finally {
    await act(() => Effect.runPromise(Scope.close(scope, Exit.void)))
  }
}

const surface = '[data-chatgpt-mod-surface="agent"]'
const click = (name: string) => {
  const button = within(document.body).getByRole("button", { name })
  button.focus()
  fireEvent.click(button)
  return button
}

test("a neighboring build keeps the native composer despite matching markup", async () => {
  await run("26.1209.22211", async () => {
    click("client-new-thread-temporary unavailable")
    await waitFor(() => {
      expect(document.querySelectorAll(surface)).toHaveLength(0)
      expect(layout().hasAttribute("inert")).toBe(false)
    })
  })
})

test("the React view owns the whole composer and returns focus to the same editor", async () => {
  const native = layout()
  const editor = element("[data-codex-composer]")
  const toolbar = element("[data-composer-leading-controls]")
  const transcript = element("[data-rail-chat-transcript]")
  const original = native.outerHTML
  await run(version, async () => {
    const trigger = click("alpha native")
    expect(trigger.isConnected).toBe(false)
    expect(element(surface).nextElementSibling).toBe(native)
    expect(native.hasAttribute("inert")).toBe(true)
    expect(getComputedStyle(native).display).toBe("none")
    expect(toolbar.closest("[inert]")).toBe(native)
    expect(editor.closest("[inert]")).toBe(native)
    expect(transcript.closest("[inert]")).toBeNull()
    click("Back alpha")
    expect(document.activeElement).toBe(editor)
    expect(native.hasAttribute("inert")).toBe(false)
    expect(document.querySelector(surface)).toBeNull()
    click("alpha native")
    await waitFor(() => {
      expect(document.querySelectorAll(surface)).toHaveLength(1)
    })
  })
  expect(document.querySelector(surface)).toBeNull()
  expect(native.outerHTML).toBe(original)
})

test("stale actions are blocked and A's claim survives missing evidence and navigation to B", async () => {
  await run(version, async () => {
    click("alpha native")
    const stale = within(element(surface)).getByText("Back alpha")
    row().dataset["sidebarArchiveThreadId"] = "beta"
    fireEvent.click(stale)
    await waitFor(() => {
      expect(document.querySelectorAll(surface)).toHaveLength(0)
      expect(layout().hasAttribute("inert")).toBe(false)
    })
    row().dataset["sidebarArchiveThreadId"] = "alpha"
    await waitFor(() => {
      expect(document.querySelectorAll(surface)).toHaveLength(1)
    })
    response().dataset["responseAnnotationConversation"] = "beta"
    await waitFor(() => {
      expect(document.querySelectorAll(surface)).toHaveLength(0)
    })
    show("alpha")
    await waitFor(() => {
      expect(document.querySelectorAll(surface)).toHaveLength(1)
    })
    show("beta")
    await waitFor(() => {
      expect(document.querySelectorAll(surface)).toHaveLength(0)
      expect(layout().hasAttribute("inert")).toBe(false)
      expect(within(layout()).queryByText("beta native")).not.toBeNull()
    })
    show("alpha")
    await waitFor(() => {
      expect(document.querySelector(surface)?.textContent).toBe("Back alpha")
    })
    click("Back alpha")
    expect(document.querySelector(surface)).toBeNull()
  })
})
