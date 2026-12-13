import { Schema } from "effect"

export const OpaqueId = Schema.String.check(
  Schema.isBetweenLength(1, 512),
  Schema.isTrimmed(),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
)
