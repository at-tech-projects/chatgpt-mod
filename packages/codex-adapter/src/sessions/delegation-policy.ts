import {
  AGENT_PROVISION_PROMPT,
  type AppServer,
  AppServerError,
  PREVIOUS_AGENT_PROVISION_PROMPTS,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { Id } from "./protocol.ts"

const work = new Set([
  "turn/start",
  "turn/steer",
  "review/start",
  "thread/queue/add",
  "thread/queue/update",
  "thread/queue/start",
  "thread/goal/set",
  "thread/injectItems",
  "thread/shellCommand",
  "thread/realtime/start",
  "thread/realtime/appendText",
  "thread/realtime/appendAudio",
])

const targeted = Schema.is(Schema.Struct({ threadId: Id }))
// An older plugin build can still send the previous fixed text. Keep it free of rewrites too.
const provisioning = Schema.is(
  Schema.Struct({
    input: Schema.Tuple([
      Schema.Struct({
        text: Schema.Literals([AGENT_PROVISION_PROMPT, ...PREVIOUS_AGENT_PROVISION_PROMPTS]),
      }),
    ]),
  }),
)

/** The page RPC can rewrite arguments but cannot cancel a call. Keep plugin rewrites off
 * locked chats and the fixed provisioning input on both the RPC and the preload paths. */
export const protectAppServer = (
  server: AppServer["Service"],
  required: (threadId: string) => boolean,
): AppServer["Service"] => ({
  ...server,
  request: (method, params) =>
    Effect.suspend(() =>
      work.has(method) && targeted(params) && required(params.threadId)
        ? Effect.fail(new AppServerError({ method, message: "This chat requires delegation" }))
        : server.request(method, params),
    ),
  interceptRequests: (method, transform) =>
    work.has(method)
      ? server.interceptRequests(method, async (params) => {
          if (!targeted(params)) return params
          const source = params.threadId
          if (required(source)) return params
          if (method === "turn/start" && provisioning(params)) return params
          const result = await transform(structuredClone(params))
          if (required(source)) return params
          return targeted(result) && !required(result.threadId) ? result : params
        })
      : server.interceptRequests(method, transform),
})
