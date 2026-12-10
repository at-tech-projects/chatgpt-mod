/** Colors shared by buttons, badges and other tinted controls (Codex "data-color"). */
export const INTENT_COLORS = [
  "primary",
  "secondary",
  "danger",
  "success",
  "warning",
  "info",
  "discovery",
  "caution",
] as const

export type IntentColor = (typeof INTENT_COLORS)[number]

/** Fill styles (Codex "data-variant") and the tokens each of them reads. */
export const INTENT_PARTS = {
  solid: ["bg", "bg-hover", "bg-active", "text", "ring"],
  soft: ["bg", "bg-hover", "bg-active", "text", "ring"],
  outline: ["border", "border-hover", "bg-hover", "bg-active", "text", "text-hover", "ring"],
  ghost: ["bg-hover", "bg-active", "text", "text-hover", "ring"],
} as const

export type IntentVariant = keyof typeof INTENT_PARTS

type PartOf<V extends IntentVariant> = (typeof INTENT_PARTS)[V][number]

export type IntentTokenName =
  | { [V in IntentVariant]: `${IntentColor}-${V}-${PartOf<V>}` }[IntentVariant]
  | `${IntentColor}-text`
