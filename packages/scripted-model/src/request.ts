import { Option, Schema } from "effect"

/** Élément de l'entrée réduit à son type, son rôle et son texte. */
interface ModelItem {
  readonly type?: string
  readonly role?: string
  /** Texte des parties d'un message, sortie d'un outil ou arguments d'un appel. */
  readonly text: string
}

/** Outil proposé au modèle. Un outil d'espace de noms porte le nom de son espace. */
interface ModelTool {
  readonly namespace?: string
  readonly name: string
  readonly parameters?: unknown
}

/** Requête reçue sur `POST /v1/responses`, avec des vues prêtes pour les règles d'un test. */
export interface ModelRequest {
  readonly model: string
  /** Corps JSON tel que reçu. */
  readonly body: unknown
  /** Champ `input` du corps, sans transformation. */
  readonly input: ReadonlyArray<unknown>
  /** Entrée aplatie dans l'ordre reçu. */
  readonly items: ReadonlyArray<ModelItem>
  /** Textes de tous les éléments, séparés par un saut de ligne. */
  readonly text: string
  /** Outils proposés, espaces de noms dépliés. */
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
