import { afterAll, afterEach, expect, mock, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { AgentFeed } from "../../src/agent/focus.ts"
import type { Target } from "../../src/agent/target.ts"
import type { Board, TicketProgress, TrackingView } from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { writable } = await import("@chatgpt-mod/sdk")
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react")
const { AgentView } = await import("../../src/views/tracking/agent.tsx")
const { Inspector } = await import("../../src/views/tracking/inspector.tsx")
afterEach(cleanup)
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const focus: Target = {
  projectId: "project",
  jobId: "job",
  source: "sqlite",
  ticketVersion: "1",
  chatId: "parent",
  ticketId: "42",
  agentId: "child",
  phase: "Tests",
  attempt: 2,
  title: "Export PDF",
}
const step = {
  agentId: focus.agentId,
  jobId: focus.jobId,
  label: focus.phase,
  attempt: 2,
  state: "active",
  evidence: "",
} as const
const progress: TicketProgress = {
  jobId: focus.jobId,
  id: focus.ticketId,
  ticketVersion: focus.ticketVersion,
  agent: "Ada",
  agentId: focus.agentId,
  phase: focus.phase,
  state: "active",
  detail: "",
  history: [],
  steps: [step],
}
const live: AgentFeed = {
  status: "ready",
  items: [
    { id: "m", kind: "message", text: "**Vérification** <img src=x>" },
    { id: "c", kind: "command", text: "bun test **/*.ts", status: "completed" },
  ],
}
const noop = (): void => undefined
const fixture = () => {
  const view = writable<TrackingView>({
    projectId: "project",
    project: "Atlas",
    source: { kind: "sqlite" },
    tickets: [{ id: focus.ticketId, title: focus.title, body: "", version: "1", state: "open" }],
    selected: null,
    progress: [progress],
    protectedSession: { status: "protected", chatId: focus.chatId, reason: "" },
    busy: false,
    error: "",
    more: false,
    concurrency: 1,
    summary: "",
  })
  const board = {
    view,
    openAgent: mock(noop),
    act: mock(noop),
    select: noop,
    refresh: noop,
    loadMore: noop,
    create: noop,
    update: noop,
    configure: noop,
    protect: noop,
    startBatch: noop,
    insertSummary: noop,
  } satisfies Board
  const patch = (change: Partial<TrackingView>) => {
    act(() => {
      view.set({ ...view.get(), ...change })
    })
  }
  return { props: { board, focus, live, onReturn: mock(noop) }, patch }
}
const button = (name: string) => screen.getByRole("button", { name })
const steer = "Préciser à l’agent"
const back = "Retour à l’orchestration"

test("the inspector only offers the available active agent", () => {
  const {
    props: { board },
    patch,
  } = fixture()
  const { openAgent, ...without } = board
  const ui = render(<Inspector board={without} />)
  expect(screen.queryByText("Voir l’agent")).toBeNull()
  ui.rerender(<Inspector board={board} />)
  fireEvent.click(button("Voir l’agent"))
  expect(openAgent).toHaveBeenCalledWith(focus.ticketId)
  patch({ progress: [{ ...progress, state: "done" }] })
  expect(screen.queryByText("Voir l’agent")).toBeNull()
})

test("public messages, literal commands, steering and return stay scoped to the focused ticket", () => {
  const { props } = fixture()
  render(<AgentView {...props} />)
  expect(screen.getByText("Ada")).toBeDefined()
  expect(screen.getByText("Vérification").tagName).toBe("STRONG")
  expect(screen.getByText("bun test **/*.ts").tagName).toBe("CODE")
  expect(screen.getByText("Terminée")).toBeDefined()
  fireEvent.click(button(steer))
  fireEvent.change(screen.getByLabelText("Précision"), { target: { value: "Tester le clavier" } })
  fireEvent.click(button("Envoyer"))
  expect(props.board.act).toHaveBeenCalledWith("42", "steer", "Tester le clavier", undefined, focus)
  fireEvent.click(button(back))
  expect(props.onReturn).toHaveBeenCalledTimes(1)
})

test("a stale target unmounts the prompt and cannot steer any replacement", () => {
  const { props, patch } = fixture()
  const ui = render(<AgentView {...props} />)
  fireEvent.click(button(steer))
  for (const change of [
    { chatId: "other" },
    { ticketId: "43" },
    { agentId: "other" },
    { phase: "Revue" },
    { attempt: 1 },
  ]) {
    ui.rerender(<AgentView {...props} focus={{ ...focus, ...change }} />)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.queryAllByText("Vérification").length).toBe(0)
    expect(screen.queryByRole("group")).toBeNull()
    expect(button(back)).toBeDefined()
  }
  ui.rerender(<AgentView {...props} />)
  fireEvent.click(button(steer))
  patch({ progress: [{ ...progress, agentId: "other" }] })
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(screen.queryByText(steer)).toBeNull()
  patch({ progress: [{ ...progress, state: "paused" }] })
  expect(screen.queryByRole("group")).toBeNull()
  patch({
    progress: [progress],
    protectedSession: { chatId: focus.chatId, status: "blocked", reason: "Révoqué" },
  })
  expect(screen.queryAllByText("bun test **/*.ts").length).toBe(0)
  patch({ progress: [progress], protectedSession: null })
  expect(screen.queryByRole("group")).toBeNull()
  expect(props.board.act).not.toHaveBeenCalled()
})

test("only the original passage can supply a proof after the ticket moves on", () => {
  const { props, patch } = fixture()
  const ui = render(<AgentView {...props} live={{ status: "loading", items: [] }} />)
  expect(screen.getByText(/Chargement/u)).toBeDefined()
  ui.rerender(<AgentView {...props} live={{ status: "unavailable", items: [] }} />)
  expect(screen.getByText(/indisponible/u)).toBeDefined()
  const done = { ...step, state: "done", evidence: "**12 tests réussis**" } as const
  const next = { ...progress, phase: "Revue", agentId: "reviewer", steps: [done] }
  patch({ progress: [next] })
  expect(screen.getByText("12 tests réussis").tagName).toBe("STRONG")
  expect(screen.queryByText(/indisponible/u)).toBeNull()
  expect(screen.queryByText(steer)).toBeNull()
  patch({ progress: [{ ...next, steps: [{ ...done, attempt: 3 }] }] })
  expect(screen.queryByText("12 tests réussis")).toBeNull()
  expect(button(back)).toBeDefined()
})
