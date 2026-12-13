import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { Anchors, Conversation, definePlugin, Events, mount, on, Slots } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, fireEvent, waitFor, within } from "@testing-library/react"
import { Effect, Equal, Fiber, Schema } from "effect"
import { TestClock } from "effect/testing"

import { openMods, Witness, witnessChecks } from "../../src/conformance/behavior.ts"
import { runConformance } from "../../src/conformance/run.ts"
import { selectProfile } from "../../src/profiles.ts"
import { fixture, receive, startCore } from "../harness.ts"

const appVersion = "26.1201.41126"
const { profile } = selectProfile(appVersion)
let home = ""
let settings = ""

beforeAll(async () => {
  GlobalRegistrator.register()
  home = await fixture("codex-26.1201.html")
  settings = await fixture("settings-26.1201.html")
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const selector = '[data-chatgpt-mod-anchor="sidebar.projects-header"]'
const controls = () => within(document.body).queryAllByRole("button", { name: "Filter projects" })
const snapshot = () => {
  const hosts = document.querySelectorAll(selector)
  const buttons = controls()
  const button = buttons[0]
  return {
    hosts: hosts.length,
    beforeList:
      hosts.length === 1 &&
      document.querySelector("#project-list")?.previousElementSibling === hosts[0],
    buttons: buttons.length,
    focusable:
      button !== undefined &&
      button.tabIndex === 0 &&
      !button.matches(":disabled") &&
      button.closest(selector) === hosts[0],
  }
}

const nativeControls = () =>
  within(document.body)
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label"))

const turn = (threadId: string, id: number) =>
  receive({
    type: "mcp-notification",
    hostId: "local",
    method: "turn/started",
    params: {
      threadId,
      turn: { id: String(id), status: "inProgress", error: null, durationMs: null, items: [] },
    },
  })

const alias = (id: string) => {
  if (id === "chat-1") return "A"
  if (id === "chat-2") return "B"
  return id === "child" ? "child" : "other"
}

const switchChat = async (misroute: boolean) => {
  await turn("chat-1", 1)
  act(() => {
    for (const row of document.querySelectorAll<HTMLElement>(
      "[data-app-action-sidebar-thread-id]",
    )) {
      const active = row.dataset["appActionSidebarThreadId"] === "local:chat-2"
      row.dataset["appActionSidebarThreadActive"] = String(active)
    }
  })
  await turn(misroute ? "chat-2" : "chat-1", 2)
  await turn("chat-2", 3)
  await receive({
    type: "mcp-notification",
    hostId: "local",
    method: "thread/started",
    params: { thread: { id: "child", parentThreadId: "chat-1" } },
  })
  await turn("child", 4)
}

type Fault = "misplaced" | "inert" | "wrong-chat" | "duplicate"

const replay = async (fault?: Fault): Promise<Witness> => {
  document.body.innerHTML = home
  const before = nativeControls()
  const turns: Array<NonNullable<Witness["turns"]>[number]> = []
  let count = 0
  const Filter = () => (
    <button
      type="button"
      onClick={() => {
        if (fault !== "inert") count += 1
      }}
    >
      Filter projects
    </button>
  )
  const plugin = definePlugin({
    id: "qualification",
    inject: [Slots, Events],
    config: Schema.Struct({}),
    setup: () =>
      Effect.all([
        mount(Anchors.Sidebar.ProjectsHeader, Filter),
        on(
          Conversation.TurnStarted,
          ({ chatId, turnId, active, origin }) => {
            turns.push({ chat: alias(chatId), turn: Number(turnId), active, origin })
          },
          { auxiliary: true },
        ),
      ]),
  })
  const { host, close, statuses } = await startCore([plugin])
  try {
    expect(statuses.map((status) => status.state)).toEqual(["active", "active"])
    const header = document.querySelector(selector)
    const section = document.querySelector("#projects")
    const list = document.querySelector("#project-list")
    if (header === null || section === null || list === null)
      throw new Error("missing fixture target")
    const first = within(document.body).getByRole("button", { name: "Filter projects" })
    if (fault === "misplaced") section.append(header)
    if (fault === "duplicate") section.prepend(header.cloneNode(true))
    const mounted = snapshot()
    const actions = [count]
    fireEvent.click(first)
    actions.push(count)
    const replacement = list.cloneNode(true)
    act(() => {
      section.replaceChildren(replacement)
    })
    await waitFor(() => {
      expect(controls()).toHaveLength(1)
    })
    const rendered = snapshot()
    act(() => {
      section.replaceChildren()
    })
    await waitFor(() => {
      expect(header.childElementCount).toBe(0)
    })
    const absent = snapshot()
    act(() => {
      section.append(replacement)
    })
    await waitFor(() => {
      expect(controls()).toHaveLength(1)
    })
    const restored = snapshot()
    const button = within(document.body).getByRole("button", { name: "Filter projects" })
    fireEvent.click(button)
    actions.push(count)

    await switchChat(fault === "wrong-chat")
    await waitFor(() => {
      expect(turns).toHaveLength(4)
    })
    await act(() => Effect.runPromise(host.unload(plugin.id)))
    fireEvent.click(button)
    actions.push(count)
    await turn("chat-2", 5)
    const nativeRestored = Equal.equals(before, nativeControls())
    return {
      source: "replayed",
      testChat: "A",
      header: {
        mounted,
        rendered,
        absent,
        restored,
        unloaded: snapshot(),
        nativeRestored,
        actions,
      },
      turns,
    }
  } finally {
    await close()
  }
}

test("the redacted Desktop snapshot replays all six behaviors without claiming a live run", async () => {
  const trace = Schema.decodeSync(Schema.fromJsonString(Witness), {
    onExcessProperty: "error",
  })(await fixture("witness-26.1209.22210.json"))
  const checks = witnessChecks(trace, selectProfile("26.1209.22210").profile)
  expect(checks).toHaveLength(6)
  expect(checks.every(({ status, source }) => status === "ok" && source === "replayed")).toBe(true)
})

test("the witness follows replacement, removal, A/B routing and cleanup", async () => {
  const trace = await replay()
  const checks = witnessChecks(structuredClone(trace), profile)
  expect(checks.filter(({ status }) => status === "skipped").map(({ id }) => id)).toEqual([
    "anchor.message.actions",
    "behavior.session.agent",
  ])
  const matched = checks.filter(({ status }) => status === "ok")
  expect(matched).toHaveLength(4)
  expect(matched.every(({ source }) => source === "replayed")).toBe(true)
  expect(document.querySelector(selector)).toBeNull()
})

for (const [fault, id] of [
  ["misplaced", "behavior.sidebar.placement"],
  ["duplicate", "behavior.sidebar.placement"],
  ["inert", "behavior.sidebar.click"],
  ["wrong-chat", "behavior.chat.routing"],
] as const) {
  test(`witness detects ${fault} independently of the kit's appearance`, async () => {
    const checks = witnessChecks(await replay(fault), profile)
    expect(checks.filter((entry) => entry.status === "broken").map((entry) => entry.id)).toEqual([
      id,
    ])
    expect(checks.find((entry) => entry.id === id)?.detail).toContain("expected")
  })
}

test("an inert Mods button fails after the bounded wait even if a panel already exists", async () => {
  document.body.innerHTML = settings
  const nav = document.createElement("div")
  nav.dataset["chatgptModSettingsNav"] = ""
  nav.append(document.createElement("button"))
  document.body.append(nav)
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const check = yield* openMods(document, profile).pipe(Effect.forkChild)
      yield* TestClock.adjust("5 seconds")
      return yield* Fiber.join(check)
    }).pipe(Effect.provide(TestClock.layer())),
  )
  expect(result).toMatchObject({ id: "behavior.settings.open", status: "broken" })
})

const conformance = async (witness?: Witness) => {
  document.body.innerHTML = settings
  const { close } = await startCore([])
  try {
    return await Effect.runPromise(
      runConformance({
        ...(witness === undefined ? {} : { witness }),
        appVersion,
        profile,
        doc: document,
        exact: true,
        bridge: false,
        theme: { profile: profile.name, source: profile.source, missing: [] },
        observed: { rpc: new Map([[profile.rpc.request, 1]]), window: 0, threads: 0 },
        approvals: () => 0,
        request: Effect.succeed(null),
        codex: { _tag: "Unavailable", reason: "fixture" },
        codexReport: {
          buttonPill: null,
          glyphs: 0,
          wanted: 0,
          missingGlyphs: [],
          nativeButton: "off",
        },
        scenes: {
          ready: Effect.void,
          home: Effect.succeed(true),
          settings: Effect.succeed(true),
        },
        tabs: () => ({
          controller: false,
          registry: false,
          scope: false,
          navigation: false,
          reason: null,
        }),
        native: Effect.succeed([]),
      }),
    )
  } finally {
    await close()
  }
}

test("conformance observes the Mods click, inventories SDK anchors and skips absent witnesses", async () => {
  const report = await conformance()
  const anchors = Object.values(Anchors).flatMap(
    (group: Readonly<Record<string, { readonly id: string }>>) =>
      Object.values(group).map(({ id }) => `anchor.${id}`),
  )
  expect(
    report.checks
      .map(({ id }) => id)
      .filter((id) => id.startsWith("anchor."))
      .toSorted(),
  ).toEqual(anchors.toSorted())
  expect(report.checks.find(({ id }) => id === "behavior.settings.open")?.status).toBe("ok")
  expect(report.checks.find(({ id }) => id === "behavior.chat.routing")?.status).toBe("skipped")
  expect(report.checks.find(({ id }) => id === "anchor.message.actions")?.status).toBe("skipped")
  expect(report.checks.find(({ id }) => id === "behavior.session.agent")?.status).toBe("skipped")
  expect(new Set(report.fidelityPlan.map(({ id }) => id)).size).toBe(50)
  expect(report.fidelityPlan).toContainEqual({
    id: "menu",
    scene: "menu",
    parts: ["surface", "item"],
  })
})

const chat = {
  source: "observed",
  testChat: "A",
  message: { chat: "A", id: "M", hosts: 1, actions: [0, 1], remaining: 0 },
  agent: { chat: "A", views: [0, 1, 0], nativeVisible: [true, false, true] },
  turns: [
    { chat: "A", turn: 1, active: true, origin: "user" },
    { chat: "A", turn: 2, active: false, origin: "user" },
    { chat: "B", turn: 3, active: true, origin: "user" },
    { chat: "child", turn: 4, active: false, origin: "auxiliary" },
  ],
} as const satisfies Witness
const chatIds = ["anchor.message.actions", "behavior.session.agent", "behavior.chat.routing"]

test("a chat witness replaces the contextual skip exactly once and needs no sidebar witness", async () => {
  const report = await conformance(chat)
  expect(report.witness).toEqual(chat)
  for (const id of chatIds) {
    const matches = report.checks.filter((entry) => entry.id === id)
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({ status: "ok", source: "observed" })
  }
  expect(report.checks.find(({ id }) => id === "behavior.sidebar.click")?.status).toBe("skipped")
})

const chatStatuses = (trace: Witness) =>
  witnessChecks(trace, profile)
    .filter(({ id }) => chatIds.includes(id))
    .map(({ status }) => status)

test("a missing target, absent section or matching prefix provides no proof", () => {
  expect(
    chatStatuses({
      source: "observed",
      message: chat.message,
      agent: chat.agent,
      turns: chat.turns,
    }),
  ).toEqual(["skipped", "skipped", "skipped"])
  expect(chatStatuses({ source: "observed", testChat: "A", agent: chat.agent })).toEqual([
    "skipped",
    "ok",
    "skipped",
  ])
  expect(
    chatStatuses({
      ...chat,
      message: { ...chat.message, actions: [0] },
      agent: { ...chat.agent, views: [0, 1], nativeVisible: [true, false] },
      turns: chat.turns.slice(0, 1),
    }),
  ).toEqual(["skipped", "skipped", "skipped"])
})

test("wrong message, ineffective click, leaked host, wrong owner and failed restoration stay local", () => {
  for (const [id, change] of [
    ["anchor.message.actions", { message: { ...chat.message, chat: "B" } }],
    ["anchor.message.actions", { message: { ...chat.message, id: "other" } }],
    ["anchor.message.actions", { message: { ...chat.message, actions: [0, 0] } }],
    ["anchor.message.actions", { message: { ...chat.message, remaining: 1 } }],
    ["behavior.session.agent", { agent: { ...chat.agent, chat: "B" } }],
    ["behavior.session.agent", { agent: { ...chat.agent, views: [0, 2, 0] } }],
    ["behavior.session.agent", { agent: { ...chat.agent, nativeVisible: [true, false, false] } }],
    ["behavior.chat.routing", { turns: [...chat.turns, chat.turns[0]] }],
  ] as const) {
    const checks = witnessChecks({ ...chat, ...change }, profile)
    expect(checks.filter((entry) => entry.status === "broken").map((entry) => entry.id)).toEqual([
      id,
    ])
  }
})

test("unexpected private fields are rejected before the report is assembled", async () => {
  const raw = { ...chat, message: { ...chat.message, text: "private content" } }
  const report = await conformance(raw)
  expect(report.witness).toBeUndefined()
  expect(report.checks.find(({ id }) => id === "anchor.message.actions")?.status).toBe("broken")
  expect(JSON.stringify(report)).not.toContain("private content")
})
