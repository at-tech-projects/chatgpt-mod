import { Effect, Schema } from "effect"

import { AGENT_PROVISION_PROMPT } from "../../sessions/provision-prompt.ts"
import { SessionError, type Sessions } from "../../sessions/sessions.ts"
import { WorktreeRequest, type Worktrees } from "../../worktrees/worktrees.ts"
import type { State } from "./simulated-state.ts"

const unavailable = (message: string) =>
  Effect.fail(new SessionError({ reason: "unavailable", message }))
const provision = (state: State) => (id: string) =>
  Effect.suspend(() => {
    if (!state.protectedIds.has(id)) return unavailable("Missing guard")
    const parent = state.get(id)
    const capacity = state.capacities.get(id)
    const child = capacity && capacity.used >= capacity.limit ? undefined : state.create(id)
    if (capacity && child) capacity.used++
    const key = child?.id ?? "refused-" + parent.turns.length
    const turn = state.begin("coordinate-" + key, AGENT_PROVISION_PROMPT)
    state.threads.set(id, {
      ...parent,
      turns: [
        ...parent.turns,
        {
          ...turn,
          status: "completed",
          completedAt: 2,
          items: [
            { kind: "agent-dispatch", id: "dispatch-" + key },
            {
              kind: "agent-call",
              id: "call-" + key,
              tool: "spawnAgent",
              status: child ? "completed" : "failed",
              senderThreadId: id,
              receiverThreadIds: child ? [child.id] : [],
              agentsStates: {},
            },
          ],
        },
      ],
    })
    return Effect.succeed(turn)
  })

// Like Codex, archiving a child frees no place in its parent's session.
const archive = (state: State) => (id: string) =>
  Effect.suspend(() => {
    const current = state.get(id)
    if (current.parentThreadId === null || current.status.type !== "idle")
      return unavailable("Cannot archive")
    state.threads.set(id, { ...current, status: { type: "notLoaded" } })
    return Effect.void
  })

// Like Codex, reloading a root at rest forgets its created agents. Running children continue.
const recycle = (state: State) => (id: string) =>
  Effect.suspend(() => {
    const item = state.threads.get(id)
    if (
      !item ||
      item.parentThreadId !== null ||
      item.status.type !== "idle" ||
      item.turns.at(-1)?.status === "inProgress" ||
      !state.protectedIds.has(id)
    )
      return unavailable("Root busy or unguarded")
    const capacity = state.capacities.get(id)
    if (capacity) capacity.used = 0
    state.recycled.push(id)
    return Effect.succeed({
      chatId: id,
      status: "guarded" as const,
      reason: "Simulator",
      coordinationAvailable: true,
    })
  })

const validTarget = (value: unknown) =>
  Schema.is(WorktreeRequest)(value) && value._tag === "Preflight"

const worktreeTurn =
  (
    state: State,
    host: Worktrees["Service"],
    start: Sessions["Service"]["startTurn"],
  ): NonNullable<Sessions["Service"]["startWorktreeTurn"]> =>
  (target, text, options) =>
    Effect.gen(function* () {
      if (!validTarget(target)) return yield* unavailable("Invalid preflight")
      const result = yield* host.execute(target)
      const agent = state.threads.get(target.agentId)
      if (
        result._tag !== "Ready" ||
        !agent ||
        result.cwd !== agent.cwd ||
        agent.parentThreadId !== target.chatId ||
        agent.canAcceptDirectInput !== true ||
        state.threads.get(target.chatId)?.status.type !== "idle" ||
        !state.protectedIds.has(target.chatId)
      )
        return yield* unavailable("Checkout unavailable")
      return yield* start(agent.id, text, options)
    })

const guarded = (state: State): Partial<Sessions["Service"]> => {
  const proof = (chatId: string) => ({
    chatId,
    status: state.protectedIds.has(chatId) ? ("guarded" as const) : ("blocked" as const),
    reason: "Simulator",
    ...(state.protectedIds.has(chatId) && { coordinationAvailable: true }),
  })
  return {
    protection: (id) => Effect.sync(() => proof(id)),
    createGuarded: (id, options) =>
      Effect.sync(() => {
        if (!state.threads.has(id)) return proof(id)
        const parent = state.create(null)
        if (options)
          state.capacities.set(parent.id, { limit: options.maxConcurrentThreads, used: 0 })
        state.protectedIds.add(parent.id)
        return proof(parent.id)
      }),
    // Only the folder of a known root chat stands for a project of the simulator.
    createGuardedAt: (target, options) =>
      Effect.suspend(() => {
        const known = [...state.threads.values()].some(
          (item) => item.parentThreadId === null && item.cwd === target.cwd,
        )
        if (!known) return unavailable("Unknown project folder")
        const parent = state.create(null)
        state.threads.set(parent.id, { ...parent, name: target.name ?? null })
        if (options)
          state.capacities.set(parent.id, { limit: options.maxConcurrentThreads, used: 0 })
        state.protectedIds.add(parent.id)
        return Effect.succeed(proof(parent.id))
      }),
    requestAgent: provision(state),
    archive: archive(state),
    recycleGuarded: recycle(state),
    resumeGuarded: (id, options) =>
      Effect.sync(() => {
        const item = state.get(id)
        if (item.status.type !== "notLoaded" || item.parentThreadId !== null)
          return { chatId: id, status: "blocked" as const, reason: "Not unloaded" }
        state.threads.set(id, { ...item, status: { type: "idle" } })
        const limit = options?.maxConcurrentThreads ?? state.capacities.get(id)?.limit
        if (limit !== undefined) state.capacities.set(id, { limit, used: 0 })
        state.protectedIds.add(id)
        return proof(id)
      }),
  }
}

export const worktreeOperations = (
  state: State,
  host: Worktrees["Service"] | undefined,
  canProtect: boolean,
  start: (state: State, readOnly?: boolean, strict?: boolean) => Sessions["Service"]["startTurn"],
): Partial<Sessions["Service"]> => ({
  bindWorktree: (id, cwd) =>
    Effect.suspend(() => {
      const item = state.threads.get(id)
      if (!item || item.parentThreadId === null || item.status.type !== "idle")
        return unavailable("Invalid binding")
      state.threads.set(id, { ...item, cwd })
      return Effect.void
    }),
  ...(host && { startReadOnlyWorktreeTurn: worktreeTurn(state, host, start(state, true)) }),
  ...(host &&
    !canProtect && {
      ...guarded(state),
      startGuardedDiscussion: (id: string, text: string) =>
        Effect.suspend(() =>
          state.protectedIds.has(id) && text.trim()
            ? start(state, false, false)(id, text)
            : unavailable("Missing guard or message"),
        ),
      startWorktreeTurn: worktreeTurn(state, host, start(state)),
    }),
})
