import { Effect } from "effect"

import type { AgentRequestOptions } from "../../sessions/guard-options.ts"
import { AGENT_PROVISION_PROMPT } from "../../sessions/provision-prompt.ts"
import { SessionError, type SessionTurn } from "../../sessions/sessions.ts"
import type { State } from "./simulated-state.ts"

const unavailable = (message: string) =>
  Effect.fail(new SessionError({ reason: "unavailable", message }))

type Channel = "output" | "instructions"
interface Attempt {
  readonly model: string
  readonly channel: Channel
}

/**
 * Visible coordination models. `failing` models reject every dispatch before any output.
 * `rejectsOutput` models only reject the request sent as a tool output without call_id.
 * `provider` and `openaiBaseUrl` stand for the parent's provider and the openai_base_url of its
 * configuration. Only "openai" without a base URL starts with the tool output.
 */
export const coordinationState = () => ({
  models: ["coordinator"] as string[],
  failing: new Set<string>(),
  rejectsOutput: new Set<string>(),
  provider: "openai" as string | null,
  openaiBaseUrl: null as string | null,
  remembered: new Map<string, string>(),
  channels: new Map<string, "instructions">(),
  attempts: [] as {
    readonly parentId: string
    readonly model: string
    readonly channel: Channel
    readonly failed: boolean
  }[],
})

const record = (state: State, id: string, turn: SessionTurn, failed: boolean) => {
  const parent = state.get(id)
  state.threads.set(id, {
    ...parent,
    status: failed ? { type: "systemError" } : { type: "idle" },
    turns: [...parent.turns, turn],
  })
}

// Without the tool output, the request travels in the turn's instructions and leaves no item.
const requestItems = (channel: Channel, key: string): SessionTurn["items"] =>
  channel === "output" ? [{ kind: "agent-dispatch", id: "dispatch-" + key }] : []

// Like Codex with a provider that refuses the request: the turn fails before any output.
const fail = (state: State, id: string, { model, channel }: Attempt) => {
  const key = "failed-" + String(state.coordination.attempts.length)
  const turn = state.begin("coordinate-" + key, AGENT_PROVISION_PROMPT)
  state.coordination.attempts.push({ parentId: id, model, channel, failed: true })
  const failed = {
    ...turn,
    status: "failed" as const,
    completedAt: 2,
    error: "tool result requires a non-empty string call_id",
    items: requestItems(channel, key),
  }
  record(state, id, failed, true)
  return failed
}

const spawn = (state: State, id: string, { model, channel }: Attempt) => {
  state.coordination.attempts.push({ parentId: id, model, channel, failed: false })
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
        ...requestItems(channel, key),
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

// Like the host: the remembered channel, otherwise the provider decides before any attempt.
const channelFor = (state: State, id: string): Channel => {
  const { channels, provider, openaiBaseUrl } = state.coordination
  if (channels.has(id)) return "instructions"
  return provider === "openai" && openaiBaseUrl === null ? "output" : "instructions"
}

export const coordinationReason = (state: State, id: string) =>
  "Simulator. La coordination utilise " +
  (coordinationFor(state, id) ?? "aucun modèle") +
  "." +
  (channelFor(state, id) === "instructions" ? " La demande passe par les consignes du tour." : "")

const works = (state: State, { model, channel }: Attempt) =>
  !state.coordination.failing.has(model) &&
  !(channel === "output" && state.coordination.rejectsOutput.has(model))

const remember = (state: State, id: string, first: Attempt, used: Attempt) => {
  if (used.channel !== first.channel) state.coordination.channels.set(id, "instructions")
  if (used.model !== first.model) state.coordination.remembered.set(id, used.model)
}

// Like the host, which removes a rejected tool output from the history before renewing.
const withdraw = (state: State, id: string, turnId: string) => {
  const parent = state.get(id)
  state.threads.set(id, { ...parent, turns: parent.turns.filter((turn) => turn.id !== turnId) })
}

// The first attempt, then the renewals after a failure before any output.
const attemptsFor = (state: State, id: string, explicit: string | undefined): Attempt[] => {
  const model = explicit ?? coordinationFor(state, id)
  if (model === undefined) return []
  const first: Attempt = { model, channel: channelFor(state, id) }
  const next =
    explicit === undefined ? state.coordination.models.find((m) => m !== model) : undefined
  return [
    first,
    ...(first.channel === "output" ? [{ model, channel: "instructions" as const }] : []),
    ...(next === undefined ? [] : [{ model: next, channel: "instructions" as const }]),
  ]
}

// Same rule as the host: after a failure before any output, the same model without the tool
// output, then the next model in automatic mode. The parent keeps what worked.
const provision = (state: State) => (id: string, options?: AgentRequestOptions) =>
  Effect.suspend(() => {
    if (!state.protectedIds.has(id)) return unavailable("Missing guard")
    const explicit = options?.coordinationModel
    if (explicit !== undefined && !state.coordination.models.includes(explicit))
      return unavailable("Unknown coordination model")
    const attempts = attemptsFor(state, id, explicit)
    const [first] = attempts
    let last: SessionTurn | undefined
    for (const attempt of attempts) {
      if (works(state, attempt)) {
        if (first && attempt !== first) remember(state, id, first, attempt)
        return Effect.succeed(spawn(state, id, attempt))
      }
      last = fail(state, id, attempt)
      if (attempt.channel === "output" && attempt !== attempts.at(-1)) withdraw(state, id, last.id)
    }
    return last === undefined ? unavailable("No coordination model") : Effect.succeed(last)
  })

export const coordinationOperations = (state: State) => ({
  requestAgent: provision(state),
  listCoordinationModels: Effect.sync((): readonly string[] => [...state.coordination.models]),
})
