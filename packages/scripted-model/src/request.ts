import { Option, Schema } from "effect"

/** An input item reduced to its type, its role and its text. */
interface ModelItem {
  readonly type?: string
  readonly role?: string
  /** Text of a message's parts, a tool's output or a call's arguments. */
  readonly text: string
}

/** A tool offered to the model. A tool from a namespace carries the namespace's name. */
interface ModelTool {
  readonly namespace?: string
  readonly name: string
  readonly parameters?: unknown
}

/** A request received on `POST /v1/responses`, with views ready for a test's rules. */
export interface ModelRequest {
  readonly model: string
  /** The JSON body as received. */
  readonly body: unknown
  /** The body's `input` field, unchanged. */
  readonly input: ReadonlyArray<unknown>
  /** The input flattened in the order received. */
  readonly items: ReadonlyArray<ModelItem>
  /** The texts of all items, separated by a line break. */
  readonly text: string
  /** The tools offered, with namespaces unfolded. */
  readonly tools: ReadonlyArray<ModelTool>
}

const Body = Schema.Struct({
  model: Schema.String,
  input: Schema.Array(Schema.Unknown),
  tools: Schema.optionalKey(Schema.Array(Schema.Unknown)),
})
const Item = Schema.Struct({
  type: Schema.optionalKey(Schema.String),
  role: Schema.optionalKey(Schema.String),
  content: Schema.optionalKey(Schema.Unknown),
  output: Schema.optionalKey(Schema.Unknown),
  arguments: Schema.optionalKey(Schema.String),
})
const Part = Schema.Struct({ text: Schema.String })
const Tool = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  parameters: Schema.optionalKey(Schema.Unknown),
  tools: Schema.optionalKey(Schema.Array(Schema.Unknown)),
})
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))
const decodeBody = Schema.decodeUnknownOption(Body)
const decodeItem = Schema.decodeUnknownOption(Item)
const decodePart = Schema.decodeUnknownOption(Part)
const decodeTool = Schema.decodeUnknownOption(Tool)

// A message holds a string or text parts. A tool output may use the same two shapes.
const textOf = (value: unknown): string => {
  if (typeof value === "string") return value
  if (!Array.isArray(value)) return ""
  return value.map((part) => Option.getOrUndefined(decodePart(part))?.text ?? "").join("")
}

const flattenItem = (raw: unknown): ModelItem => {
  const item = Option.getOrUndefined(decodeItem(raw))
  if (item === undefined) return { text: "" }
  const text = textOf(item.content) + textOf(item.output) + (item.arguments ?? "")
  return {
    ...(item.type === undefined ? {} : { type: item.type }),
    ...(item.role === undefined ? {} : { role: item.role }),
    text,
  }
}

const toolOf = (tool: typeof Tool.Type, namespace?: string): ReadonlyArray<ModelTool> =>
  tool.name === undefined
    ? []
    : [
        {
          ...(namespace === undefined ? {} : { namespace }),
          name: tool.name,
          ...(tool.parameters === undefined ? {} : { parameters: tool.parameters }),
        },
      ]

const flattenTool = (raw: unknown): ReadonlyArray<ModelTool> => {
  const tool = Option.getOrUndefined(decodeTool(raw))
  if (tool === undefined) return []
  if (tool.tools === undefined) return toolOf(tool)
  return tool.tools.flatMap((entry) => {
    const inner = Option.getOrUndefined(decodeTool(entry))
    return inner === undefined ? [] : toolOf(inner, tool.name)
  })
}

/** Decodes a request body. None when it is not a Responses request. */
export const parseRequest = (raw: string): Option.Option<ModelRequest> =>
  Option.flatMap(decodeJson(raw), (body) =>
    Option.map(decodeBody(body), (decoded) => {
      const items = decoded.input.map(flattenItem)
      return {
        model: decoded.model,
        body,
        input: decoded.input,
        items,
        text: items.map((item) => item.text).join("\n"),
        tools: (decoded.tools ?? []).flatMap(flattenTool),
      }
    }),
  )
