import { Schema } from "effect"

import type { SessionEvent } from "./sessions.ts"

export interface Limits {
  readonly chatId: string
  /** Fraction of the known context window, in (0, 1]. */
  readonly threshold: number
  /** After confirmation, wait for a reading below this fraction. Defaults to threshold. */
  readonly rearmBelow?: number
}

export const validId = Schema.is(Schema.NonEmptyString.check(Schema.isTrimmed()))

type Usage = Extract<SessionEvent, { kind: "token-usage" }>
const contextRatio = ({ modelContextWindow, last, turnId }: Usage) =>
  validId(turnId) &&
  modelContextWindow !== null &&
  Number.isSafeInteger(modelContextWindow) &&
  modelContextWindow > 0 &&
  Number.isSafeInteger(last.totalTokens) &&
  last.totalTokens >= 0
    ? last.totalTokens / modelContextWindow
    : null

export const aboveThreshold = (
  cycle: { minimum: number },
  event: Usage,
  { threshold, rearmBelow = threshold }: Limits,
) => {
  const ratio = contextRatio(event)
  if (ratio === null) return false
  cycle.minimum = Math.min(cycle.minimum, ratio)
  return cycle.minimum < rearmBelow && ratio >= threshold
}

export const nativeStart = (event: SessionEvent) =>
  event.kind === "item-started" &&
  event.item.kind === "other" &&
  event.item.type === "contextCompaction"
    ? event.turnId
    : null

export const validLimits = ({ chatId, threshold, rearmBelow = threshold }: Limits) =>
  validId(chatId) &&
  Number.isFinite(threshold) &&
  Number.isFinite(rearmBelow) &&
  0 < rearmBelow &&
  rearmBelow <= threshold &&
  threshold <= 1
