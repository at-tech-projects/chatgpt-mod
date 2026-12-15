import {
  type ModelReply,
  type ModelRequest,
  reply,
  scriptedModel,
} from "@chatgpt-mod/scripted-model"
import { AGENT_PROVISION_PROMPT, PREVIOUS_AGENT_PROVISION_PROMPTS } from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

// Use a built-in tool catalog including apply_patch. The provider remains local and scripted.
export const editModel = "gpt-5.5"
// Stands for a provider that refuses every coordination request before any output: the tool
// output without call_id, and the request carried by the turn instructions alone.
export const strictModel = "strict"
// Stand for a proxy that turns a tool output without call_id into user text, like opencodex. The
// second one belongs to the CLI's bundled catalog, which gives it its own mode messages.
export const proxiedModel = "proxied"
export const catalogModel = "gpt-6.2-sol"
// Like Sonnet through opencodex: an output without call_id is rejected, never shown as text.
export const anthropicModel = "anthropic/claude-sonnet-5-5"
const proxied = [proxiedModel, catalogModel, anthropicModel]
const rejecting = new Set([strictModel, anthropicModel])
const ready = "Reply READY only. Do not use any tools or do any work."

const decodeOutput = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("function_call_output"),
    call_id: Schema.optionalKey(Schema.String),
  }),
)
const orphanOutput = (item: unknown) => {
  const entry = decodeOutput(item)
  return Option.isSome(entry) && (entry.value.call_id ?? "") === ""
}

// The scripted model acts only on a request in the latest mode message of the developer. A tool
// output without call_id reads as user text, so it neither ends a request nor answers READY.
const requestToken = ({ input, items }: ModelRequest) => {
  const last = items.at(-1)
  if (last?.type === "function_call_output") {
    if (!orphanOutput(input.at(-1))) return "done"
  } else if (last?.text.trim() === ready) return "ready"
  const mode = items
    .toReversed()
    .find((item) => item.role === "developer" && item.text.includes("<collaboration_mode>"))
  return /COORDINATION REQUEST ([a-f0-9]{12}) is active/u.exec(mode?.text ?? "")?.[1] ?? "none"
}
const rejected = () =>
  reply.reject(400, "tool result requires a non-empty string call_id", "invalid_request_error")

// strict refuses every active request, the rejecting models any tool output without call_id.
const refuses = (model: string, active: boolean, orphan: boolean) =>
  (model === strictModel && active) || (rejecting.has(model) && orphan)

export const prompts = {
  start: "session-fixture-initial",
  review: "session-fixture-review",
  delegate: "session-fixture-delegate",
  child: "session-fixture-child",
  job: "session-fixture-job",
  finish: "session-fixture-finish",
  // Answered after a delay, so the root can be reloaded while the child is in its turn.
  slow: "session-fixture-slow",
}

// The only tool call this provider emits. The CLI itself must create the child.
const spawnAgent = (id: string, message: string) =>
  reply.tool({ id, namespace: "multi_agent_v1", name: "spawn_agent", arguments: { message } })

const known = new Set(["offline", editModel, strictModel, ...proxied])

// A child's notification can reach the parent while the request is still active. The scripted
// models carry out each request once, like the root's rules require.
const startProxy = (served: Set<string>) => {
  const tokens: string[] = []
  let declined = 0
  const answer = (request: ModelRequest) => {
    const token = requestToken(request)
    if (token === "done") return reply.text("")
    if (token === "ready") return reply.text("READY")
    if (token === "none") {
      declined++
      return reply.text("Aucun agent créé.")
    }
    if (served.has(token)) return reply.text("✓")
    served.add(token)
    tokens.push(token)
    return spawnAgent("request" + tokens.length, ready)
  }
  return { answer, tokens, declined: () => declined }
}

const startScript = () => {
  const served = new Set<string>()
  const proxy = startProxy(served)
  const seen = new Set<string>()
  const models = new Map<string, number>()
  let rejections = 0
  let orphanOutputs = 0
  const spawnSchemas: unknown[] = []
  let spawned = false
  let provisioned = 0
  // Older receipts may hold the previous fixed request. Both still ask for one child.
  const provisions = [AGENT_PROVISION_PROMPT, ...PREVIOUS_AGENT_PROVISION_PROMPTS].map((text) =>
    JSON.stringify(text).slice(1, -1),
  )
  const asks = (text: string) => provisions.some((provision) => text.includes(provision))
  const spawn = (requested: boolean, request: ModelRequest) => {
    const tool = request.tools.find(
      (entry) => entry.namespace === "multi_agent_v1" && entry.name === "spawn_agent",
    )
    if (!tool) return reply.reject(422, "spawn_agent is not offered")
    spawnSchemas.push(tool.parameters)
    if (requested) {
      provisioned++
      return spawnAgent("new" + provisioned, ready)
    }
    spawned = true
    return spawnAgent("initial", prompts.child)
  }
  const answerText = (input: string): ModelReply => {
    const slow = input.includes(prompts.slow)
    if (
      asks(input) ||
      input.includes("Reply READY only.") ||
      input.includes(prompts.finish) ||
      slow
    ) {
      const text = input.includes(prompts.finish) || slow ? "verified result" : "READY"
      return slow ? reply.delay(2500, reply.text(text)) : reply.text(text)
    }
    return reply.hold()
  }
  const record = (input: string) => {
    for (const prompt of Object.values(prompts)) {
      if (input.includes(prompt)) seen.add(prompt)
    }
  }
  // The request arrives as the tool output, or only in the turn instructions. Each one once.
  const fresh = (input: readonly unknown[], token: string) => {
    const active = token.length === 12
    const requested = asks(JSON.stringify(input.at(-1) ?? null)) || (active && !served.has(token))
    if (requested && active) served.add(token)
    return requested
  }
  const respond = (request: ModelRequest): ModelReply => {
    if (!known.has(request.model)) return reply.reject(400, "Unknown model " + request.model)
    models.set(request.model, (models.get(request.model) ?? 0) + 1)
    const orphan = request.input.some(orphanOutput)
    if (orphan) orphanOutputs++
    const token = requestToken(request)
    if (refuses(request.model, token.length === 12, orphan)) {
      rejections++
      return rejected()
    }
    if (proxied.includes(request.model)) return proxy.answer(request)
    const input = JSON.stringify(request.input)
    record(input)
    const requested = fresh(request.input, token)
    if (requested || (!spawned && input.includes(prompts.delegate)))
      return spawn(requested, request)
    return answerText(input)
  }
  const counters = {
    received: (prompt: string) => seen.has(prompt),
    spawnSchemas,
    /** Requests received for this model. */
    requestsFor: (model: string) => models.get(model) ?? 0,
    /** Requests refused for a tool output without call_id. */
    rejections: () => rejections,
    /** Requests that carried a tool output without call_id, rejected or not. */
    orphanOutputs: () => orphanOutputs,
    /** Request tokens on which the proxied models created a child. */
    coordinationTokens: proxy.tokens,
    /** Proxied model turns that found no active request and created nothing. */
    declined: proxy.declined,
  }
  return { respond, counters }
}

export const localProvider = Effect.gen(function* () {
  const { respond, counters } = startScript()
  const model = yield* scriptedModel(respond)
  return {
    url: model.url,
    ...counters,
    /** Number of model requests so far, to read only the later ones with sentSince. */
    requests: () => model.requests().length,
    /** Whether a request after the given count carried this text, instructions included. */
    sentSince: (count: number, text: string) =>
      model
        .requests()
        .slice(count)
        .some((request) =>
          JSON.stringify(request.body).includes(JSON.stringify(text).slice(1, -1)),
        ),
    close: model.close,
  }
})
