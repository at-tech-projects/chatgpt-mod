import { afterAll, afterEach, expect, mock, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { Target } from "../../src/agent/target.ts"
import type {
  AgentQuestion,
  Board,
  TicketProgress,
  TrackingView,
} from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { writable } = await import("@chatgpt-mod/sdk")
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react")
const { targetOf } = await import("../../src/agent/target.ts")
const { keepScope } = await import("../../src/tracking/board.ts")
const { AgentView } = await import("../../src/views/tracking/agent.tsx")
const { Questions } = await import("../../src/views/tracking/questions.tsx")
const { Digest } = await import("../../src/views/tracking/root-summary.tsx")
afterEach(cleanup)
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const question = (taskId: string): AgentQuestion => ({
  taskId,
  agentId: "child-" + taskId,
  jobId: "job-" + taskId,
  attempt: 2,
  question: "Quel format pour " + taskId + " ?",
  context: "Export de la liste",
  scopeChange: false,
})
const step = ({ agentId, jobId, attempt }: AgentQuestion, label: string) => ({
  agentId,
  jobId,
  attempt,
  label,
  state: "waiting" as const,
  evidence: "",
})
const dev = question("dev")
const scope = question("scope")
const quality = question("quality")
const waiting = (item = dev, label = "Développement"): TicketProgress => ({
  id: "2",
  ticketVersion: "v2",
  phase: label,
  agent: null,
  state: "waiting",
  detail: "",
  history: [],
  steps: [step(item, label)],
  questions: [item],
})
const group: TicketProgress = {
  ...waiting(),
  phase: "Spécification",
  steps: [{ label: "Spécification", attempt: 0, state: "waiting", evidence: "" }],
  missions: [
    { ...step(scope, "Périmètre"), id: "scope" },
    { ...step(quality, "Validation"), id: "quality" },
  ],
  questions: [scope, quality],
}

const focusFor = (item = dev, phase = "Développement"): Target => ({
  projectId: "project",
  source: "sqlite",
  chatId: "parent",
  ticketId: "2",
  title: "Export",
  ticketVersion: "v2",
  missionId: item.taskId,
  jobId: item.jobId,
  agentId: item.agentId,
  attempt: item.attempt,
  phase,
})
const noop = (): void => undefined
const fixture = (progress = waiting()) => {
  const view = writable<TrackingView>({
    projectId: "project",
    project: "Atlas",
    source: { kind: "sqlite" },
    protectedSession: { status: "guarded", chatId: "parent", reason: "" },
    tickets: [
      { id: "1", title: "Import", version: "v1", body: "", state: "open" },
      { id: "2", title: "Export", version: "v2", body: "", state: "open" },
    ],
    selected: "1",
    progress: [progress],
    busy: false,
    more: false,
    concurrency: 2,
    error: "",
    summary: "",
  })
  const board = {
    view,
    act: mock(noop),
    openAgent: mock(noop),
    select: mock(noop),
    refresh: noop,
    loadMore: noop,
    create: noop,
    update: noop,
    configure: noop,
    protect: noop,
    startBatch: noop,
    insertSummary: mock(noop),
  } satisfies Board
  const patch = (change: Partial<TrackingView>) => {
    act(() => {
      view.set({ ...view.get(), ...change })
    })
  }
  const onReturn = mock(noop)
  const show = (focus = focusFor()) =>
    render(
      <AgentView
        board={board}
        focus={focus}
        live={{ status: "loading", items: [] }}
        onReturn={onReturn}
      />,
    )
  return { board, view, patch, show, onReturn }
}
const press = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }))
}
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
const discuss = "Je veux en discuter"
const message = "Message à l’agent"

test("the badge counts questions before other states without selecting their tickets", () => {
  const { board, patch } = fixture(group)
  patch({
    progress: [
      group,
      { ...waiting(), id: "1", ticketVersion: "v1", questions: [], state: "blocked" },
    ],
  })
  render(<Digest board={board} chatId="parent" open={noop} />)
  const toggle = screen.getByRole("button", { name: "Déplier le pilotage" })
  expect(toggle.textContent).toStartWith("2 questions")
  expect(toggle.textContent).toContain("1 bloqué")
  expect(toggle.textContent).not.toContain("décision")
  fireEvent.click(toggle)
  expect(screen.getByText("#1 Import")).toBeDefined()
  expect(screen.getByText(scope.question)).toBeDefined()
  const second = within(screen.getByRole("article", { name: "#2 Export · Validation · Passage 2" }))
  expect(second.getByText(quality.question)).toBeDefined()
  expect(second.getByText(quality.context)).toBeDefined()
  fireEvent.click(second.getByRole("button", { name: discuss }))
  expect(board.openAgent).toHaveBeenCalledWith("2", "quality")
  fireEvent.change(second.getByLabelText("Réponse"), { target: { value: "  CSV  " } })
  fireEvent.click(second.getByRole("button", { name: "Répondre" }))
  expect(board.act).toHaveBeenCalledWith(
    "2",
    "answer",
    "CSV",
    "quality",
    focusFor(quality, "Validation"),
  )
  expect(board.select).not.toHaveBeenCalled()
  patch({ progress: [waiting()] })
  expect(toggle.textContent).toStartWith("1 question")
  expect(screen.queryByText(scope.question)).toBeNull()
})

for (const [id, label] of [
  ["spec", "Spécification"],
  ["dev", "Développement"],
  ["tests", "Tests"],
  ["review", "Revue"],
] as const) {
  test("questions target the exact " + id + " task independently of the current selection", () => {
    const item = question(id)
    const { board, view } = fixture(waiting(item, label))
    render(<Questions board={board} view={view.get()} />)
    press(discuss)
    expect(board.openAgent).toHaveBeenCalledWith("2", id)
    type("Réponse", "  ")
    press("Répondre")
    expect(board.act).not.toHaveBeenCalled()
    type("Réponse", "CSV")
    press("Répondre")
    expect(board.act).toHaveBeenCalledWith("2", "answer", "CSV", id, focusFor(item, label))
  })
}

test("a stale card cannot open the next agent or carry its decision into a new attempt", () => {
  const { board, view, patch } = fixture()
  const cards = render(<Questions board={board} view={view.get()} />)
  type("Réponse", "CSV")
  const next = { ...dev, attempt: 3, jobId: "next", agentId: "replacement" }
  patch({ progress: [waiting(next)] })
  press(discuss)
  press("Répondre")
  expect(board.openAgent).not.toHaveBeenCalled()
  expect(board.act).not.toHaveBeenCalled()
  cards.rerender(<Questions board={board} view={view.get()} />)
  expect(screen.getByDisplayValue("")).toBe(screen.getByLabelText("Réponse"))
  press("Répondre")
  expect(board.act).not.toHaveBeenCalled()
  type("Réponse", "PDF")
  press("Répondre")
  expect(board.act).toHaveBeenCalledWith("2", "answer", "PDF", "dev", focusFor(next))
})

test("a pending discussion is private to the agent view and loses its controls with access", () => {
  const dialogue = [{ prompt: "Quel impact ?", reply: "Deux colonnes" }]
  const { board, view, show, patch } = fixture(waiting({ ...dev, dialogue, discussing: true }))
  const list = render(<Questions board={board} view={view.get()} />)
  expect(screen.queryByText("Deux colonnes")).toBeNull()
  press(discuss)
  expect(board.openAgent).toHaveBeenCalledWith("2", "dev")
  list.unmount()
  show()
  expect(screen.getByText("Deux colonnes")).toBeDefined()
  expect(screen.getByLabelText(message).hasAttribute("disabled")).toBe(true)
  expect(screen.getByLabelText("Réponse").hasAttribute("disabled")).toBe(true)
  patch({ worktreesAvailable: false })
  expect(screen.getByText("Rétablissez l’accès au dépôt pour continuer.")).toBeDefined()
  expect(screen.queryByLabelText(message)).toBeNull()
  expect(screen.queryByLabelText("Réponse")).toBeNull()
  expect(board.act).not.toHaveBeenCalled()
})

test("several exchanges stay with the child until an explicit decision", () => {
  const { board, show, patch, onReturn } = fixture()
  show()
  expect(screen.getByText(dev.question)).toBeDefined()
  expect(screen.getByText(dev.context)).toBeDefined()
  expect(screen.queryByText("Préciser à l’agent")).toBeNull()
  expect(screen.queryByText(/Chargement de l’activité/u)).toBeNull()
  type("Réponse", "CSV")
  const dialogue: { prompt: string; reply: string }[] = []
  for (const [prompt, reply] of [
    ["Quelles options ?", "CSV ou PDF"],
    ["Pourquoi ?", "Pour le tri"],
  ] as const) {
    type(message, prompt)
    press("Envoyer")
    expect(board.act).toHaveBeenLastCalledWith("2", "discuss", prompt, "dev", focusFor())
    patch({ progress: [waiting({ ...dev, discussing: true, dialogue: [...dialogue] })] })
    expect(screen.getByText("L’agent prépare sa réponse…")).toBeDefined()
    press("Répondre")
    press("Envoyer")
    expect(board.act).toHaveBeenCalledTimes(dialogue.length + 1)
    dialogue.push({ prompt, reply })
    patch({ progress: [waiting({ ...dev, dialogue: [...dialogue] })] })
    expect(screen.getByText(prompt)).toBeDefined()
    expect(screen.getByText(reply)).toBeDefined()
  }
  expect(screen.getByText("CSV ou PDF")).toBeDefined()
  press("Répondre")
  expect(board.act).toHaveBeenLastCalledWith("2", "answer", "CSV", "dev", focusFor())
  press("Retour à l’orchestration")
  expect(onReturn).toHaveBeenCalledTimes(1)
  expect(board.insertSummary).not.toHaveBeenCalled()
  expect(board.select).not.toHaveBeenCalled()
})

test("keeping the current scope sends only the fixed answer after discussion ends", () => {
  const change = { ...dev, scopeChange: true }
  const { board, show, patch } = fixture(waiting({ ...change, discussing: true }))
  show()
  const keep = "Conserver le périmètre actuel"
  press(keep)
  expect(board.act).not.toHaveBeenCalled()
  patch({ progress: [waiting(change)] })
  type(message, "Une autre possibilité ?")
  press(keep)
  expect(board.act).toHaveBeenCalledTimes(1)
  expect(board.act).toHaveBeenCalledWith("2", "answer", keepScope, "dev", focusFor())
})

test("a scope change allows discussion and requires confirmation before stopping the ticket", () => {
  const { board, view, show } = fixture(waiting({ ...dev, scopeChange: true }))
  const list = render(<Questions board={board} view={view.get()} />)
  expect(screen.queryByText("Répondre")).toBeNull()
  press(discuss)
  expect(board.openAgent).toHaveBeenCalledWith("2", "dev")
  list.unmount()
  show()
  expect(screen.queryByLabelText("Réponse")).toBeNull()
  type(message, "Quel impact ?")
  press("Envoyer")
  expect(board.act).toHaveBeenCalledWith("2", "discuss", "Quel impact ?", "dev", focusFor())
  press("Arrêter le ticket")
  expect(board.act).toHaveBeenCalledTimes(1)
  press("Annuler")
  expect(board.act).toHaveBeenCalledTimes(1)
  expect(screen.queryByLabelText("Réponse")).toBeNull()
  press("Arrêter le ticket")
  press("Confirmer l’arrêt")
  expect(board.act).toHaveBeenLastCalledWith("2", "stop")
})

test("a working specialist can still be inspected and steered while another is waiting", () => {
  const active = { ...step(quality, "Validation"), id: "quality", state: "active" as const }
  const { board, view, show } = fixture({
    ...group,
    questions: [scope],
    missions: [{ ...step(scope, "Périmètre"), id: "scope" }, active],
  })
  const focus = focusFor(quality, "Validation")
  expect(targetOf(view.get(), "parent", "2", "quality")).toEqual(focus)
  show(focus)
  expect(screen.queryByText(scope.question)).toBeNull()
  press("Préciser à l’agent")
  type("Précision", "Vérifier le tri")
  press("Envoyer")
  expect(board.act).toHaveBeenCalledWith("2", "steer", "Vérifier le tri", "quality", focus)
})
