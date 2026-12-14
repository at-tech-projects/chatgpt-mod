import { afterAll, expect, test } from "bun:test"

import type { Sessions as SessionService, SessionStatus } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Deferred, Effect } from "effect"

import { child, turn } from "../turns.ts"

GlobalRegistrator.register()
const { Notifications, Sessions, SessionError } = await import("@chatgpt-mod/sdk")
const { createCodexSimulator, makeTestSessions } = await import("@chatgpt-mod/sdk/testing")
const { within } = await import("@testing-library/react")
const { watchNativeRequests } = await import("../../src/tracking/native-requests.ts")
const { contributionBoard } = await import("../contribution-board.tsx")
const { callAt, open } = await import("../orchestrator-driver.ts")

afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const input = "waitingOnUserInput"
const approval = "waitingOnApproval"
const active = (...activeFlags: (typeof input | typeof approval)[]): SessionStatus => ({
  type: "active",
  activeFlags,
})

test("Suivi groups native requests per child and only notifies newly observed flags", async () => {
  const sim = createCodexSimulator({ allowProtectedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  try {
    await ui.create("Synchroniser un document")
    const parent = await ui.protect()
    await ui.press("Lancer")
    const agent = callAt(sim, 0).threadId
    const status = (threadId: string, value: SessionStatus) =>
      ui.emit({ kind: "status", threadId, status: value })
    const requests = () => within(ui.panel()).queryByRole("region", { name: "Demandes de Codex" })
    const titles = () => ui.core.notices.map((notice) => notice.title)
    await status(parent, active(approval))
    await status("other-child", active(input))
    expect(requests()).toBeNull()
    expect(titles()).toEqual([])

    await status(agent, active(input))
    expect(requests()?.textContent).toContain("Saisie requise")
    expect(requests()?.textContent).toContain("Synchroniser un document")
    await status(agent, active(input, approval))
    await status(agent, active(approval, input, input))
    expect(requests()?.textContent).toContain("Saisie et autorisation requises")
    expect(titles()).toEqual(["Saisie requise", "Autorisation requise"])

    await status(agent, active(approval))
    expect(requests()?.textContent).toContain("Autorisation requise")
    await status(agent, active())
    expect(requests()).toBeNull()
    expect(titles()).toHaveLength(2)
    await status(agent, active(approval))
    expect(titles()).toHaveLength(3)
    await ui.press("Ouvrir dans Codex")
    expect(ui.core.conversation.get().chatId).toBe(agent)
    expect(sim.server.turns).toHaveLength(1)
    expect(sim.server.steering).toEqual([])
    ui.core.showChat(parent)
    expect(requests()?.textContent).toContain("Autorisation requise")
    await status(agent, { type: "idle" })
    expect(requests()).toBeNull()
  } finally {
    await ui.close()
  }
})

const observe = (read: SessionService["Service"]["read"]) =>
  Effect.gen(function* () {
    const { view } = contributionBoard()
    const sessions = makeTestSessions({ read })
    const notices: string[] = []
    const requests = yield* watchNativeRequests(view, "parent").pipe(
      Effect.provideService(Sessions, sessions.service),
      Effect.provideService(Notifications, {
        show: ({ title }) =>
          Effect.sync(() => {
            notices.push(title)
          }),
      }),
    )
    yield* Effect.yieldNow
    return { view, requests, notices, emit: sessions.emit }
  })

test("a thread with the wrong parent or identity cannot publish requests, even by event", () =>
  Effect.gen(function* () {
    const { emit, requests, notices } = yield* observe((id) =>
      Effect.succeed(
        child(id, {
          status: active(input),
          ...(id === "agent-1"
            ? { parentThreadId: "other" }
            : { parentThreadId: "parent", id: "other" }),
        }),
      ),
    )
    for (const threadId of ["agent-1", "agent-2"])
      emit({ kind: "status", threadId, status: active(approval) })
    yield* Effect.yieldNow
    expect(requests.get()).toEqual([])
    expect(notices).toEqual([])
  }).pipe(Effect.scoped, Effect.runPromise))

test("a late snapshot cannot overwrite a newer status or reopen a closed child", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<void>()
    const { emit, requests, notices } = yield* observe((id) =>
      Deferred.await(gate).pipe(
        Effect.as(child(id, { parentThreadId: "parent", status: active(approval) })),
      ),
    )
    emit({ kind: "status", threadId: "agent-1", status: active(input) })
    emit({ kind: "closed", threadId: "agent-2" })
    emit({ kind: "status", threadId: "agent-2", status: active(input) })
    expect(requests.get()).toEqual([])
    yield* Deferred.completeWith(gate, Effect.void)
    yield* Effect.yieldNow
    expect(requests.get()).toMatchObject([{ target: { agentId: "agent-1" }, flags: [input] }])
    expect(notices).toEqual(["Saisie requise"])
  }).pipe(Effect.scoped, Effect.runPromise))

test("an unconfirmed read keeps the last request until a verified update or reassignment", () =>
  Effect.gen(function* () {
    let unavailable = false
    const { requests, emit, notices, view } = yield* observe((id) =>
      unavailable
        ? Effect.fail(new SessionError({ reason: "unavailable", message: "offline" }))
        : Effect.succeed(child(id, { parentThreadId: "parent", status: active(input, approval) })),
    )
    expect(requests.get()).toHaveLength(2)
    const threadId = "agent-2"
    unavailable = true
    emit({ kind: "turn-completed", threadId, turn: { ...turn("end"), status: "completed" } })
    yield* Effect.yieldNow
    const design = () => requests.get().find(({ target }) => target.agentId === threadId)
    expect(design()?.uncertain).toBe(true)
    emit({ kind: "status", threadId, status: active(approval, input) })
    expect(design()?.uncertain).toBe(false)
    emit({ kind: "closed", threadId })
    expect(design()).toBeUndefined()
    emit({ kind: "status", threadId, status: active(approval) })
    expect(design()).toBeUndefined()
    expect(requests.get()).toHaveLength(1)
    view.set({ ...view.get(), progress: [] })
    emit({ kind: "status", threadId: "agent-1", status: active(input) })
    yield* Effect.yieldNow
    expect(requests.get()).toEqual([])
    expect(notices).toEqual(["Saisie et autorisation requises", "Saisie et autorisation requises"])
  }).pipe(Effect.scoped, Effect.runPromise))
