import { keysOf } from "../internal/cx.ts"
import { INTENT_COLORS, INTENT_PARTS, type IntentVariant } from "../theme/intents.ts"
import { defaultThemeCss } from "../theme/tokens.ts"

import button from "./button.css" with { type: "text" }
import controls from "./controls.css" with { type: "text" }
import dialog from "./dialog.css" with { type: "text" }
import display from "./display.css" with { type: "text" }
import fields from "./fields.css" with { type: "text" }
import markdown from "./markdown.css" with { type: "text" }
import overlay from "./overlay.css" with { type: "text" }

const variants: ReadonlyArray<IntentVariant> = keysOf(INTENT_PARTS)

/** `.cgm-intent[data-color=x]` exposes the tokens of intent x as local `--_i-*` variables. */
const intentCss = () =>
  INTENT_COLORS.map((color) => {
    const parts = variants.flatMap((variant) =>
      INTENT_PARTS[variant].map(
        (part) => `--_i-${variant}-${part}:var(--cgm-${color}-${variant}-${part});`,
      ),
    )
    const selector =
      color === "secondary"
        ? ".cgm-intent,.cgm-intent[data-color=secondary]"
        : `.cgm-intent[data-color=${color}]`
    return `${selector}{${parts.join("")}--_i-text:var(--cgm-${color}-text);}`
  }).join("\n")

/** Every rule of the kit: class selectors prefixed `cgm-`, outside cascade layers (ADR 0008). */
export const UI_STYLESHEET = [
  defaultThemeCss(),
  intentCss(),
  button,
  fields,
  markdown,
  overlay,
  controls,
  dialog,
  display,
].join("\n")

/** Bumped with the stylesheet so a newer kit loaded in the same page does not reuse an older one. */
const STYLESHEET_ID = "chatgpt-mod-ui-1"

/**
 * Rendered by every component: React hoists it into <head> once per document (same href), so
 * components work wherever they are mounted without any setup.
 */
export const UiStyles = () => (
  <style href={STYLESHEET_ID} precedence="chatgpt-mod-ui">
    {UI_STYLESHEET}
  </style>
)
