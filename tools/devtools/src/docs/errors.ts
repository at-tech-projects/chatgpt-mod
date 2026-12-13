import { Schema } from "effect"

export class DocumentationError extends Schema.TaggedError<
  DocumentationError,
  { readonly brand: unique symbol }
>()("DocumentationError", { message: Schema.String }) {}
