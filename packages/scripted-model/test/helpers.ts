import { Schema } from "effect"

import type { ScriptedModel } from "../src/index.ts"

/** Posts a Responses request to the scripted model. */
export const post = (model: ScriptedModel, body: unknown, init: RequestInit = {}) =>
  fetch(model.url + "/responses", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  })

/** A minimal user turn for the given model. */
export const turn = (text: string, model = "gpt-5.5") => ({
  model,
  input: [{ type: "message", role: "user", content: [{ type: "input_text", text }] }],
})

const decodeData = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
)

/** Splits a server-sent events body into named frames with their JSON data. */
export const frames = async (response: Response) =>
  (await response.text())
    .split("\n\n")
    .filter((chunk) => chunk !== "")
    .map((chunk) => {
      const [event = "", data = ""] = chunk.split("\n")
      return {
        event: event.replace("event: ", ""),
        data: decodeData(data.replace("data: ", "")),
      }
    })

/** The id of a response object inside a frame. */
export const responseId = Schema.decodeUnknownSync(Schema.Struct({ id: Schema.String }))
