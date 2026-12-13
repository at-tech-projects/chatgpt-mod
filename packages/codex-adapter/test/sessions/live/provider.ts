import { AGENT_PROVISION_PROMPT } from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

// Use a built-in tool catalog including apply_patch. The provider remains local and scripted.
export const editModel = "gpt-5.5"

export const prompts = {
  start: "session-fixture-initial",
  review: "session-fixture-review",
  delegate: "session-fixture-delegate",
  child: "session-fixture-child",
  job: "session-fixture-job",
  finish: "session-fixture-finish",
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
  let requests = 0
  const spawnSchemas: unknown[] = []
  let spawned = false
  let provisioned = 0
  const provision = JSON.stringify(AGENT_PROVISION_PROMPT).slice(1, -1)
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
  const reply = (input: string) => {
    if (
      input.includes(provision) ||
      input.includes("Reply READY only.") ||
      input.includes(prompts.finish)
    ) {
      const answer = crypto.randomUUID()
      return complete("resp_" + answer, {
        type: "message",
        id: "msg_" + answer,
        role: "assistant",
        content: [
          {
            type: "output_text",
            text: input.includes(prompts.finish) ? "verified result" : "READY",
          },
        ],
      })
    }
    return hold()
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
      const body = decode(await request.json())
      if (
        Option.isNone(body) ||
        (body.value.model !== "offline" && body.value.model !== editModel)
      ) {
        return new Response(null, { status: 400 })
      }
      const input = JSON.stringify(body.value.input)
      for (const prompt of Object.values(prompts)) {
        if (input.includes(prompt)) seen.add(prompt)
      }
      const requested = JSON.stringify(body.value.input.at(-1) ?? null).includes(provision)
      if (requested || (!spawned && input.includes(prompts.delegate)))
        return spawn(requested, body.value.tools)
      return reply(input)
    },
  })
  return {
    url: `http://127.0.0.1:${server.port}/v1`,
    received: (prompt: string) => seen.has(prompt),
    requests: () => requests,
    spawnSchemas,
    close: () => server.stop(true),
  }
}

export const localProvider = Effect.acquireRelease(Effect.sync(startProvider), (provider) =>
  Effect.promise(provider.close),
)
