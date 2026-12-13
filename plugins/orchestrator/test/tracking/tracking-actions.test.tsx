import { afterAll, afterEach, expect, mock, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import type { Target } from "../../src/agent/target.ts"
import type { Board, TicketProgress, TrackingView } from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react")
const { AgentView } = await import("../../src/views/tracking/agent.tsx")
const { Inspector, Overview } = await import("../../src/views/index.tsx")
const { contributionBoard, progress, ticket } = await import("../contribution-board.tsx")
const { advance, restore } = await import("../../src/batch/workflow.ts")
const { progress: describe } = await import("../../src/progress/ticket.ts")
afterEach(cleanup)
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const button = (name: string | RegExp) => screen.getByRole("button", { name })
const click = (name: string) => fireEvent.click(button(name))
const correction = "Demander une correction"
const steer = "Préciser à l’agent"
const request = "Redemander une contribution · Périmètre"

const fixture = () => {
  const base = contributionBoard()
  const board = { ...base, act: mock<Board["act"]>(base.act) }
  const patch = (change: Partial<TrackingView>) => {
    act(() => {
      board.view.set({ ...board.view.get(), ...change })
    })
  }
  return { board, patch }
}

const focus: Target = {
  chatId: "parent",
  projectId: "project",
  source: "sqlite",
  ticketVersion: "1",
  ticketId: ticket.id,
  title: ticket.title,
  agentId: "agent-2",
  jobId: "run/design/1",
  missionId: "design",
  phase: "Expérience",
  attempt: 1,
}
const live = { status: "ready", items: [] } as const
const back = (): void => undefined

test("a blocked review without a failed proof can resume but cannot request a correction", () => {
  const { board, patch } = fixture()
  const phase = "Revue"
  const blocked: TicketProgress = {
    id: ticket.id,
    state: "blocked",
    phase,
    agent: null,
    detail: "Codex a refusé la création de l’agent.",
    steps: [
      { label: "Tests", state: "done", attempt: 1, evidence: "Tests réussis" },
      { label: phase, state: "ready", attempt: 1, evidence: "" },
    ],
    history: [],
  }
  patch({ progress: [blocked], selected: ticket.id })
  const ui = render(<Inspector board={board} />)
  expect(screen.queryByText(correction)).toBeNull()
  click("Reprendre")
  expect(board.act).toHaveBeenCalledWith(ticket.id, "resume")
  ui.rerender(<Overview board={board} />)
  expect(screen.queryByText(correction)).toBeNull()
  const failed = {
    label: phase,
    state: "blocked",
    attempt: 2,
    evidence: "Rapport incomplet",
  } as const
  patch({ progress: [{ ...blocked, detail: failed.evidence, steps: [failed] }] })
  click(correction)
  expect(screen.getByLabelText("Correction demandée")).toBeDefined()
})

test("an unconfirmed interruption locks even the remaining specialists and a pending stop", async () => {
  const { board, patch } = fixture()
  const initial = await Effect.runPromise(
    restore(1, [], { objective: ticket.title, runId: "run", events: [], specialists: 3 }),
  )
  const running = await Effect.runPromise(
    advance(initial, [
      { type: "start", taskId: "scope", assignee: "agent-1" },
      { type: "start", taskId: "design", assignee: focus.agentId },
    ]),
  )
  const run = await Effect.runPromise(advance(running, [{ type: "cancel" }]))
  const work = { run, id: ticket.id, source: "sqlite", version: ticket.version, problem: "" }
  const ui = render(<Inspector board={board} />)
  click("Arrêter")
  patch({ progress: [describe(work)] })
  expect(screen.queryByRole("dialog")?.textContent).toBeUndefined()
  expect(screen.getByText("Arrêt en cours")).toBeDefined()
  expect(screen.queryByRole("group", { name: /Actions pour/u })).toBeNull()
  expect(screen.queryByText("Voir l’agent")).toBeNull()
  patch({ progress: [describe({ ...work, problem: "Tour non confirmé." })] })
  expect(screen.queryByRole("button", { name: "Reprendre" })).toBeNull()
  ui.rerender(<AgentView board={board} focus={focus} live={live} onReturn={back} />)
  expect(screen.queryByText(steer)).toBeNull()
  expect(button("Retour à l’orchestration")).toBeDefined()
  expect(board.act).not.toHaveBeenCalled()
})

test("a specialist is named once and only steering targets its assignment", () => {
  const { board } = fixture()
  render(<AgentView board={board} focus={focus} live={live} onReturn={back} />)
  expect(screen.getByRole("region").textContent.split(focus.phase)).toHaveLength(2)
  click(steer)
  const dialog = screen.getByRole("dialog", { name: steer, description: /Expérience · passage 1/u })
  expect(dialog.textContent).not.toContain("Expérience · Expérience")
  const note = within(dialog).getByLabelText("Précision")
  fireEvent.change(note, { target: { value: " \n  " } })
  expect(note.getAttribute("aria-invalid")).toBe("true")
  expect(button("Envoyer").hasAttribute("disabled")).toBe(true)
  fireEvent.change(note, { target: { value: "  Tester\nau clavier  " } })
  click("Envoyer")
  click("Pause")
  click("Arrêter")
  expect(screen.getByRole("dialog").textContent).not.toContain(focus.phase)
  click("Confirmer l’arrêt")
  expect(board.act.mock.calls).toEqual([
    [ticket.id, "steer", "Tester\nau clavier", "design", focus],
    [ticket.id, "pause"],
    [ticket.id, "stop"],
  ])
})

test("a replacement job with the same agent and passage cannot receive the old prompt", () => {
  const { board, patch } = fixture()
  render(<AgentView board={board} focus={focus} live={live} onReturn={back} />)
  click(steer)
  fireEvent.change(screen.getByLabelText("Précision"), { target: { value: "Vérifier" } })
  const missions = progress.missions?.map((mission) => ({ ...mission, jobId: "other" })) ?? []
  patch({ progress: [{ ...progress, missions }] })
  expect(screen.queryByRole("dialog")?.textContent).toBeUndefined()
  expect(screen.queryByText(steer)).toBeNull()
  expect(board.act).not.toHaveBeenCalled()
})

test("steering names the child and refuses a superseded attempt", () => {
  const { board, patch } = fixture()
  const assignment = { agentId: "child", jobId: "tests/1" }
  const step = { ...assignment, label: "Tests", state: "active", attempt: 1, evidence: "" } as const
  const running: TicketProgress = {
    ...progress,
    ...assignment,
    phase: step.label,
    agent: "Lin",
    steps: [step],
  }
  patch({ progress: [running] })
  render(<Inspector board={board} />)
  click(steer)
  expect(screen.getByRole("dialog").textContent).toContain("Lin · Tests · passage 1")
  const enter = () =>
    fireEvent.change(screen.getByLabelText("Précision"), {
      target: { value: "Tester le clavier" },
    })
  enter()
  const replacement = { jobId: "replacement/1" }
  patch({ progress: [{ ...running, ...replacement, steps: [{ ...step, ...replacement }] }] })
  expect(button("Envoyer").hasAttribute("disabled")).toBe(true)
  click("Envoyer")
  expect(board.act).not.toHaveBeenCalled()
  click("Annuler")
  click(steer)
  enter()
  click("Envoyer")
  expect(board.act).toHaveBeenCalledWith(
    ticket.id,
    "steer",
    "Tester le clavier",
    undefined,
    expect.objectContaining(replacement),
  )
  click("Pause")
  expect(board.act).toHaveBeenCalledWith(ticket.id, "pause")
  patch({ progress: [{ ...running, state: "paused" }] })
  click("Reprendre")
  expect(board.act).toHaveBeenCalledWith(ticket.id, "resume")
  click("Arrêter")
  click("Confirmer l’arrêt")
  expect(board.act).toHaveBeenCalledWith(ticket.id, "stop")
})

test("changing protected chat invalidates a request even at the same ticket revision", () => {
  const { board, patch } = fixture()
  render(<Inspector board={board} />)
  click(request)
  fireEvent.change(screen.getByLabelText("Correction demandée"), { target: { value: "Préciser" } })
  patch({ protectedSession: { status: "protected", chatId: "another", reason: "" } })
  expect(button("Envoyer").hasAttribute("disabled")).toBe(true)
  expect(screen.getByRole("alert")).toBeDefined()
  expect(board.act).not.toHaveBeenCalled()
})

test("a ticket version mismatch warns and blocks work, including a pending note, but permits pause and stop", () => {
  const { board, patch } = fixture()
  const original = { ...progress, ticketVersion: ticket.version }
  patch({ progress: [original] })
  render(<Inspector board={board} />)
  click(request)
  fireEvent.change(screen.getByLabelText("Correction demandée"), { target: { value: "Vérifier" } })
  patch({ tickets: [{ ...ticket, version: "2" }] })
  expect(button("Envoyer").hasAttribute("disabled")).toBe(true)
  click("Annuler")
  expect(screen.getByRole("alert").textContent).toContain("version antérieure")
  expect(button(request).hasAttribute("disabled")).toBe(true)
  click("Pause")
  click("Arrêter")
  click("Confirmer l’arrêt")
  expect(board.act.mock.calls).toEqual([
    [ticket.id, "pause"],
    [ticket.id, "stop"],
  ])
  patch({ progress: [{ ...original, state: "paused" }] })
  expect(button("Reprendre").hasAttribute("disabled")).toBe(true)
  const step = {
    label: progress.phase,
    attempt: 1,
    state: "waiting",
    evidence: "Synthèse",
  } as const
  patch({ progress: [{ ...original, state: "waiting", steps: [step] }] })
  expect(button("Valider").hasAttribute("disabled")).toBe(true)
  expect(button(correction).hasAttribute("disabled")).toBe(true)
})

test("disclosures and the contribution dialog return focus without sending a note", () => {
  const { board } = fixture()
  render(<Inspector board={board} />)
  const toggle = button(/Contributions reçues/u)
  expect(toggle.getAttribute("aria-controls")).toBe(
    screen.getByRole("list", { name: "Spécialistes" }).id,
  )
  const proof = button("Preuve v2 · Périmètre")
  fireEvent.click(proof)
  expect(proof.getAttribute("aria-expanded")).toBe("true")
  const trigger = button(request)
  trigger.focus()
  fireEvent.click(trigger)
  const dialog = screen.getByRole("dialog", {
    description: /Périmètre · Spécification · passage 2/u,
  })
  fireEvent.keyDown(dialog, { key: "Escape" })
  expect(document.activeElement === trigger).toBe(true)
  expect(board.act).not.toHaveBeenCalled()
})
