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

const emptyCallId = (input: readonly unknown[]) =>
  input.some((item) => {
    const entry = Schema.decodeUnknownOption(
      Schema.Struct({
        type: Schema.Literal("function_call_output"),
        call_id: Schema.optionalKey(Schema.String),
      }),
    )(item)
    return Option.isSome(entry) && (entry.value.call_id ?? "") === ""
  })

const Item = Schema.Struct({
  type: Schema.optionalKey(Schema.String),
  role: Schema.optionalKey(Schema.String),
  call_id: Schema.optionalKey(Schema.String),
  output: Schema.optionalKey(Schema.String),
  content: Schema.optionalKey(
    Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
  ),
})
const flatten = (input: readonly unknown[]) =>
  input.map((raw) => {
    const item = Option.getOrUndefined(Schema.decodeUnknownOption(Item)(raw))
    if (item?.type === "function_call_output" && (item.call_id ?? "") === "")
      return {
        type: "message",
        role: "user",
        text: "[tool output for unknown call]\n" + item.output,
      }
    const text = (item?.content ?? []).map((part) => part.text ?? "").join("")
    return { type: item?.type, role: item?.role, text }
  })
// The scripted model acts only on a request in the latest mode message of the developer.
const requestToken = (input: readonly unknown[]) => {
  const items = flatten(input)
  const last = items.at(-1)
  if (last?.type === "function_call_output") return "done"
  if (last?.text.trim() === ready) return "ready"
  const mode = items
    .toReversed()
    .find((item) => item.role === "developer" && item.text.includes("<collaboration_mode>"))
  return /COORDINATION REQUEST ([a-f0-9]{12}) is active/u.exec(mode?.text ?? "")?.[1] ?? "none"
}
const rejected = () =>
  new Response(
    JSON.stringify({
      error: {
        message: "tool result requires a non-empty string call_id",
        type: "invalid_request_error",
      },
    }),
    { status: 400, headers: { "Content-Type": "application/json" } },
  )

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

const Tool = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  parameters: Schema.optionalKey(Schema.Unknown),
})
const Namespace = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  tools: Schema.optionalKey(Schema.Array(Tool)),
})
const Body = Schema.Struct({
  model: Schema.String,
  input: Schema.Array(Schema.Unknown),
  tools: Schema.optionalKey(Schema.Array(Namespace)),
})
const decode = Schema.decodeUnknownOption(Body)

const headers = { "Content-Type": "text/event-stream" }

// The only tool call this provider emits. The CLI itself must create the child.
const spawnAgent = (id: string, message: string) =>
  complete(`resp_${id}`, {
    type: "function_call",
    id: `fc_${id}`,
    namespace: "multi_agent_v1",
    name: "spawn_agent",
    call_id: `call_${id}`,
    arguments: JSON.stringify({ message }),
  })

const complete = (id: string, item: object) => {
  const usage = { input_tokens: 10, output_tokens: 2, total_tokens: 12 }
  const frames = [
    { type: "response.created", response: { id } },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { id, status: "completed", output: [item], usage } },
  ]
  return new Response(
    frames.map((frame) => `event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`).join(""),
    { headers },
  )
}

// Keep the model step active until the test interrupts its exact turn.
const hold = () =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(": waiting\n\n"))
      },
    }),
    { headers },
  )

const known = new Set(["offline", editModel, strictModel, ...proxied])

const say = (text: string) => {
  const answer = crypto.randomUUID()
  return complete("resp_" + answer, {
    type: "message",
    id: "msg_" + answer,
    role: "assistant",
    content: [{ type: "output_text", text }],
  })
}

// A child's notification can reach the parent while the request is still active. The scripted
// models carry out each request once, like the root's rules require.
const startProxy = (served: Set<string>) => {
  const tokens: string[] = []
  let declined = 0
  const answer = (input: readonly unknown[]) => {
    const token = requestToken(input)
    if (token === "done") return say("")
    if (token === "ready") return say("READY")
    if (token === "none") {
      declined++
      return say("Aucun agent créé.")
    }
    if (served.has(token)) return say("✓")
    served.add(token)
    tokens.push(token)
    return spawnAgent("request" + tokens.length, ready)
  }
  return { answer, tokens, declined: () => declined }
}

const startProvider = () => {
  const served = new Set<string>()
  const proxy = startProxy(served)
  const seen = new Set<string>()
  const bodies: string[] = []
  const models = new Map<string, number>()
  let requests = 0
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
  const spawn = (requested: boolean, tools: readonly (typeof Namespace.Type)[] = []) => {
    const namespace = tools.find((tool) => tool.name === "multi_agent_v1")
    const tool = namespace?.tools?.find((entry) => entry.name === "spawn_agent")
    if (!tool) return new Response(null, { status: 422 })
    spawnSchemas.push(tool.parameters)
    if (requested) {
      provisioned++
      return spawnAgent("new" + provisioned, ready)
    }
    spawned = true
    return spawnAgent("initial", prompts.child)
  }
  const reply = async (input: string) => {
    const slow = input.includes(prompts.slow)
    if (
      asks(input) ||
      input.includes("Reply READY only.") ||
      input.includes(prompts.finish) ||
      slow
    ) {
      if (slow) await Bun.sleep(2500)
      return say(input.includes(prompts.finish) || slow ? "verified result" : "READY")
    }
    return hold()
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
  const answer = (body: typeof Body.Type) => {
    models.set(body.model, (models.get(body.model) ?? 0) + 1)
    const orphan = emptyCallId(body.input)
    if (orphan) orphanOutputs++
    const token = requestToken(body.input)
    if (refuses(body.model, token.length === 12, orphan)) {
      rejections++
      return rejected()
    }
    if (proxied.includes(body.model)) return proxy.answer(body.input)
    const input = JSON.stringify(body.input)
    record(input)
    const requested = fresh(body.input, token)
    if (requested || (!spawned && input.includes(prompts.delegate)))
      return spawn(requested, body.tools)
    return reply(input)
  }
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      // The built-in provider tries WebSockets first. 426 makes it use HTTP at once.
      if (request.headers.get("upgrade") === "websocket") return new Response(null, { status: 426 })
      if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/responses") {
        return new Response(null, { status: 404 })
      }
      requests++
      const raw: unknown = await request.json()
      bodies.push(JSON.stringify(raw))
      const body = Option.getOrUndefined(decode(raw))
      if (body === undefined || !known.has(body.model)) return new Response(null, { status: 400 })
      return answer(body)
    },
  })
  return {
    url: `http://127.0.0.1:${server.port}/v1`,
    received: (prompt: string) => seen.has(prompt),
    /** Number of model requests so far, to read only the later ones with sentSince. */
    requests: () => requests,
    /** Whether a request after the given count carried this text, instructions included. */
    sentSince: (count: number, text: string) =>
      bodies.slice(count).some((body) => body.includes(JSON.stringify(text).slice(1, -1))),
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
    close: () => server.stop(true),
  }
}

export const localProvider = Effect.acquireRelease(Effect.sync(startProvider), (provider) =>
  Effect.promise(provider.close),
)
