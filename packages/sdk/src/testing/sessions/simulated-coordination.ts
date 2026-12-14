import { Effect } from "effect"

import type { AgentRequestOptions } from "../../sessions/guard-options.ts"
import { AGENT_PROVISION_PROMPT } from "../../sessions/provision-prompt.ts"
import { SessionError, type SessionTurn } from "../../sessions/sessions.ts"
import type { State } from "./simulated-state.ts"

const unavailable = (message: string) =>
  Effect.fail(new SessionError({ reason: "unavailable", message }))

/** Visible coordination models and providers that reject the dispatch before any output. */
export const coordinationState = () => ({
  models: ["coordinator"] as string[],
  failing: new Set<string>(),
  remembered: new Map<string, string>(),
  attempts: [] as { readonly parentId: string; readonly model: string; readonly failed: boolean }[],
})

const record = (state: State, id: string, turn: SessionTurn, failed: boolean) => {
  const parent = state.get(id)
  state.threads.set(id, {
    ...parent,
    status: failed ? { type: "systemError" } : { type: "idle" },
    turns: [...parent.turns, turn],
  })
}

// Like Codex with a provider that refuses the tool output: the turn fails with only the request.
const fail = (state: State, id: string, model: string) => {
  const key = "failed-" + String(state.coordination.attempts.length)
  const turn = state.begin("coordinate-" + key, AGENT_PROVISION_PROMPT)
  state.coordination.attempts.push({ parentId: id, model, failed: true })
  record(
    state,
    id,
    {
      ...turn,
      status: "failed",
      completedAt: 2,
      error: "tool result requires a non-empty string call_id",
      items: [{ kind: "agent-dispatch", id: "dispatch-" + key }],
    },
    true,
  )
  return turn
}

const spawn = (state: State, id: string, model: string) => {
  state.coordination.attempts.push({ parentId: id, model, failed: false })
  const capacity = state.capacities.get(id)
  const child = capacity && capacity.used >= capacity.limit ? undefined : state.create(id)
  if (capacity && child) capacity.used++
  const key = child?.id ?? "refused-" + String(state.get(id).turns.length)
  const turn = state.begin("coordinate-" + key, AGENT_PROVISION_PROMPT)
  record(
    state,
    id,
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
    false,
  )
  return turn
}

/** The model this parent coordinates with without an explicit choice. */
const coordinationFor = (state: State, id: string) => {
  const { models, remembered } = state.coordination
  const saved = remembered.get(id)
  return saved !== undefined && models.includes(saved) ? saved : models[0]
}

export const coordinationReason = (state: State, id: string) =>
  "Simulator. La coordination utilise " + (coordinationFor(state, id) ?? "aucun modèle") + "."

// Same rule as the host: one fallback to the next model in automatic mode, then remember it.
const provision = (state: State) => (id: string, options?: AgentRequestOptions) =>
  Effect.suspend(() => {
    if (!state.protectedIds.has(id)) return unavailable("Missing guard")
    const { models, failing, remembered } = state.coordination
    const explicit = options?.coordinationModel
    if (explicit !== undefined && !models.includes(explicit))
      return unavailable("Unknown coordination model")
    const first = explicit ?? coordinationFor(state, id)
    if (first === undefined) return unavailable("No coordination model")
    if (!failing.has(first)) return Effect.succeed(spawn(state, id, first))
    const failed = fail(state, id, first)
    const next = explicit === undefined ? models.find((model) => model !== first) : undefined
    if (next === undefined) return Effect.succeed(failed)
    if (failing.has(next)) return Effect.succeed(fail(state, id, next))
    remembered.set(id, next)
    return Effect.succeed(spawn(state, id, next))
  })

export const coordinationOperations = (state: State) => ({
  requestAgent: provision(state),
  listCoordinationModels: Effect.sync((): readonly string[] => [...state.coordination.models]),
})
