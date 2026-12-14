import { AGENT_PROVISION_PROMPT, PREVIOUS_AGENT_PROVISION_PROMPTS } from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

// Use a built-in tool catalog including apply_patch. The provider remains local and scripted.
export const editModel = "gpt-5.5"
// Stands for a provider that refuses a tool output without call_id, like a translation to Anthropic.
export const strictModel = "strict"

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
const decode = Schema.decodeUnknownOption(
  Schema.Struct({
    model: Schema.String,
    input: Schema.Array(Schema.Unknown),
    tools: Schema.optionalKey(Schema.Array(Namespace)),
  }),
)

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

const startProvider = () => {
  const seen = new Set<string>()
  const bodies: string[] = []
  const models = new Map<string, number>()
  let requests = 0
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
      return spawnAgent(
        "new" + provisioned,
        "Reply READY only. Do not use any tools or do any work.",
      )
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
      const answer = crypto.randomUUID()
      return complete("resp_" + answer, {
        type: "message",
        id: "msg_" + answer,
        role: "assistant",
        content: [
          {
            type: "output_text",
            text: input.includes(prompts.finish) || slow ? "verified result" : "READY",
          },
        ],
      })
    }
    return hold()
  }
  const record = (input: string) => {
    for (const prompt of Object.values(prompts)) {
      if (input.includes(prompt)) seen.add(prompt)
    }
  }
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/responses") {
        return new Response(null, { status: 404 })
      }
      requests++
      const raw: unknown = await request.json()
      bodies.push(JSON.stringify(raw))
      const body = decode(raw)
      if (Option.isNone(body) || !["offline", editModel, strictModel].includes(body.value.model)) {
        return new Response(null, { status: 400 })
      }
      models.set(body.value.model, (models.get(body.value.model) ?? 0) + 1)
      if (body.value.model === strictModel && emptyCallId(body.value.input)) return rejected()
      const input = JSON.stringify(body.value.input)
      record(input)
      const requested = asks(JSON.stringify(body.value.input.at(-1) ?? null))
      if (requested || (!spawned && input.includes(prompts.delegate)))
        return spawn(requested, body.value.tools)
      return reply(input)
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
    close: () => server.stop(true),
  }
}

export const localProvider = Effect.acquireRelease(Effect.sync(startProvider), (provider) =>
  Effect.promise(provider.close),
)
