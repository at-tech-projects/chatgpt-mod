/** Appel d'outil émis par le modèle. `arguments` est sérialisé en JSON s'il n'est pas une chaîne. */
interface ToolCall {
  readonly name: string
  readonly namespace?: string
  readonly arguments: unknown
  /** Base des identifiants `resp_`, `fc_` et `call_`. Aléatoire par défaut. */
  readonly id?: string
}

/** Réponse décidée par le script pour une requête. Construite avec `reply`. */
export type ModelReply =
  | { readonly _tag: "Text"; readonly text: string }
  | { readonly _tag: "Tool"; readonly call: ToolCall }
  | { readonly _tag: "Hold" }
  | {
      readonly _tag: "Reject"
      readonly status: number
      readonly message: string
      readonly type: string
    }
  | { readonly _tag: "Delay"; readonly ms: number; readonly reply: ModelReply }

/**
 * Constructeurs de réponses. `text` termine le tour par un message, `tool` par un appel de
 * fonction. `hold` ouvre un flux qui reste ouvert jusqu'à la fermeture du serveur. `reject`
 * renvoie une erreur JSON au format OpenAI. `delay` attend avant d'envoyer une autre réponse.
 */
export const reply = {
  text: (text: string): ModelReply => ({ _tag: "Text", text }),
  tool: (call: ToolCall): ModelReply => ({ _tag: "Tool", call }),
  hold: (): ModelReply => ({ _tag: "Hold" }),
  reject: (
    status: number,
    message: string,
    type = status >= 500 ? "server_error" : "invalid_request_error",
  ): ModelReply => ({ _tag: "Reject", status, message, type }),
  delay: (ms: number, next: ModelReply): ModelReply => ({ _tag: "Delay", ms, reply: next }),
}

/** Open streams of held replies, closed by the server on shutdown. */
export type HeldStreams = Set<ReadableStreamDefaultController<Uint8Array>>

const headers = { "Content-Type": "text/event-stream" }
const usage = { input_tokens: 10, output_tokens: 2, total_tokens: 12 }

const complete = (id: string, item: object) => {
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

const say = (text: string) => {
  const id = crypto.randomUUID()
  return complete(`resp_${id}`, {
    type: "message",
    id: `msg_${id}`,
    role: "assistant",
    content: [{ type: "output_text", text }],
  })
}

const call = ({ name, namespace, arguments: args, id = crypto.randomUUID() }: ToolCall) =>
  complete(`resp_${id}`, {
    type: "function_call",
    id: `fc_${id}`,
    ...(namespace === undefined ? {} : { namespace }),
    name,
    call_id: `call_${id}`,
    arguments: typeof args === "string" ? args : JSON.stringify(args),
  })

/** JSON error body shaped like the OpenAI API. */
export const errorResponse = (status: number, message: string, type: string) =>
  new Response(JSON.stringify({ error: { message, type } }), {
    status,
    headers: { "Content-Type": "application/json" },
  })

// Keep the model step active: a comment frame, then nothing until the server closes.
const hold = (held: HeldStreams) => {
  let own: ReadableStreamDefaultController<Uint8Array> | undefined
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      own = controller
      held.add(controller)
      controller.enqueue(new TextEncoder().encode(": waiting\n\n"))
    },
    cancel() {
      if (own !== undefined) held.delete(own)
    },
  })
  return new Response(stream, { headers })
}

/** Ends every held stream so its client sees the end of the response. */
export const releaseHeld = (held: HeldStreams) => {
  for (const controller of held) {
    try {
      controller.close()
    } catch {
      // The client already went away.
    }
  }
  held.clear()
}

/** Turns a scripted reply into the HTTP response sent to the client. */
export const render = async (chosen: ModelReply, held: HeldStreams): Promise<Response> => {
  switch (chosen._tag) {
    case "Text":
      return say(chosen.text)
    case "Tool":
      return call(chosen.call)
    case "Hold":
      return hold(held)
    case "Reject":
      return errorResponse(chosen.status, chosen.message, chosen.type)
    case "Delay":
      await Bun.sleep(chosen.ms)
      return render(chosen.reply, held)
  }
}
