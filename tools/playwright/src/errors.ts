import { Schema } from "effect"

/** A failure of the desktop harness, with a message that says what to do next. */
export class DesktopError extends Schema.TaggedError<
  DesktopError,
  { readonly brand: unique symbol }
>()("DesktopError", { message: Schema.String }) {}
