import { INTENT_COLORS, type IntentColor } from "@chatgpt-mod/ui"

import type { ThemeProfile } from "./profile.ts"

/** Codex names the "primary" soft and ghost fills "accent". */
const fill = (color: IntentColor) => (color === "primary" ? "accent" : color)

/** Codex spells the soft text of status colors "-soft-alpha". */
const softText = (color: IntentColor) =>
  color === "primary"
    ? "--color-text-accent-soft"
    : color === "secondary"
      ? "--color-text-secondary-soft"
      : `--color-text-${color}-soft-alpha`

const intent = (color: IntentColor) => {
  const c = color
  const f = fill(color)
  return {
    [`${c}-solid-bg`]: `--color-background-${c}-solid`,
    [`${c}-solid-bg-hover`]: `--color-background-${c}-solid-hover`,
    [`${c}-solid-bg-active`]: `--color-background-${c}-solid-active`,
    [`${c}-solid-text`]: `--color-text-${c}-solid`,
    [`${c}-solid-ring`]: `--color-ring-${c}-solid`,
    [`${c}-soft-bg`]: `--color-background-${f}-soft-alpha`,
    [`${c}-soft-bg-hover`]: `--color-background-${f}-soft-alpha-hover`,
    [`${c}-soft-bg-active`]: `--color-background-${f}-soft-alpha-active`,
    [`${c}-soft-text`]: softText(color),
    [`${c}-soft-ring`]: `--color-ring-${c}-soft`,
    [`${c}-outline-border`]: `--color-border-${c}-outline`,
    [`${c}-outline-border-hover`]: `--color-border-${c}-outline-hover`,
    [`${c}-outline-bg-hover`]: `--color-background-${c}-outline-hover`,
    [`${c}-outline-bg-active`]: `--color-background-${c}-outline-active`,
    [`${c}-outline-text`]: `--color-text-${c}-outline`,
    [`${c}-outline-text-hover`]: `--color-text-${c}-outline-hover`,
    [`${c}-outline-ring`]: `--color-ring-${c}-outline`,
    [`${c}-ghost-bg-hover`]: `--color-background-${f}-ghost-hover`,
    [`${c}-ghost-bg-active`]: `--color-background-${f}-ghost-active`,
    [`${c}-ghost-text`]: `--color-text-${f}-ghost`,
    [`${c}-ghost-text-hover`]: `--color-text-${f}-ghost-hover`,
    [`${c}-ghost-ring`]: `--color-ring-${c}-ghost`,
    [`${c}-text`]: `--color-text-${c === "primary" ? "accent" : c}`,
  }
}

const colors = {
  text: "--color-text",
  "text-secondary": "--color-text-secondary",
  "text-tertiary": "--color-text-tertiary",
  "text-emphasis": "--color-text-emphasis",
  "text-disabled": "--color-text-disabled",
  "text-inverse": "--color-text-inverse",
  "text-link": "--link-primary-text-color",
  "text-link-hover": "--link-primary-text-color-hover",
  surface: "--color-token-main-surface-primary",
  "surface-secondary": "--color-surface-secondary",
  "surface-tertiary": "--color-surface-tertiary",
  "surface-elevated": "--color-surface-elevated",
  "surface-elevated-secondary": "--color-surface-elevated-secondary",
  "surface-control": "--color-token-dropdown-background",
  "surface-sidebar": "--color-token-side-bar-background",
  border: "--color-border",
  "border-subtle": "--color-border-subtle",
  "border-strong": "--color-border-strong",
  "border-overlay": "--color-border-overlay",
  ring: "--color-ring",
  "fill-hover": "--color-background-secondary-ghost-hover",
  "fill-active": "--color-background-secondary-ghost-active",
  "fill-selected": "--color-token-list-hover-background",
  "fill-soft": "--color-background-neutral-soft-alpha",
  "fill-disabled": "--color-background-disabled",
  "border-disabled": "--color-border-disabled",
  backdrop: "--modal-backdrop-background",
  "input-border": "--color-border-secondary-outline",
  "input-border-hover": "--input-outline-border-color-hover",
  "input-border-focus": "--input-outline-border-color-focus",
  "input-border-invalid": "--input-border-color-invalid",
  "input-placeholder": "--input-placeholder-text-color",
  "input-soft-bg": "--input-soft-background-color",
  "tooltip-bg": "--tooltip-background-color",
  "tooltip-text": "--tooltip-text-color",
  "tooltip-border": "--tooltip-border-color",
  "tooltip-shortcut-bg": "--tooltip-shortcut-background-color",
  // Opaque like the native popover menus of 26.1201; --menu-background-color is translucent in some subtrees.
  "menu-bg": "--color-surface-elevated-secondary",
  "menu-item-hover": "--menu-item-background-color",
  "switch-track": "--switch-track-color",
  "switch-track-hover": "--switch-track-color-hover",
  "switch-track-checked": "--switch-track-color-checked",
  "switch-track-disabled": "--switch-track-color-disabled",
  "switch-thumb": "--switch-thumb-color",
  "switch-thumb-checked": "--switch-thumb-color-checked",
  "checkbox-checked-bg": "--checkbox-checked-background-color",
  "checkbox-checked-mark": "--checkbox-checked-mark-color",
  "segmented-bg": "--segmented-control-background",
  "segmented-thumb": "--segmented-control-thumb-background",
  "codeblock-bg": "--color-token-text-code-block-background",
} as const

const scale = {
  "font-sans": "--font-sans",
  "font-mono": "--font-mono",
  "font-weight-normal": "--font-ui-weight",
  "font-weight-regular": "--font-weight-normal",
  "font-weight-medium": "--font-weight-medium",
  "font-weight-semibold": "--font-weight-semibold",
  "text-xs": "--text-xs",
  "text-sm": "--text-sm",
  "text-base": "--text-base",
  "text-lg": "--text-lg",
  "heading-sm": "--text-heading-sm",
  "heading-md": "--text-heading-md",
  "heading-lg": "--text-heading-lg",
  "leading-xs": "--text-xs--line-height",
  "leading-sm": "--text-sm--line-height",
  "leading-base": "--text-base--line-height",
  "leading-lg": "--text-lg--line-height",
  space: "--spacing",
  "radius-xs": "--radius-xs",
  "radius-sm": "--radius-sm",
  "radius-md": "--radius-md",
  "radius-lg": "--radius-lg",
  "radius-xl": "--radius-xl",
  "radius-2xl": "--radius-2xl",
  "radius-full": "--radius-full",
  "corner-shape": "--codex-corner-shape",
  "toolbar-radius": "--radius-button-toolbar",
  "menu-radius": "--menu-radius",
  "menu-item-radius": "--menu-item-radius",
  "menu-padding": "var(--app-menu-gutter, var(--spacing))",
  "menu-item-padding": "calc(var(--spacing) * 1.25) calc(var(--spacing) * 2)",
  "menu-item-gap": "--menu-item-gap",
  "menu-blur": "none",
  "tooltip-radius": "--tooltip-border-radius",
  "tooltip-font-size": "--tooltip-font-size",
  "tooltip-padding-block": "--tooltip-padding-block",
  "tooltip-padding-inline": "--tooltip-padding-inline",
  "popover-radius": "--popover-radius",
  "dialog-radius": "--dialog-radius",
} as const

const sized = (prefix: string, codex: string, sizes: ReadonlyArray<string>) =>
  Object.fromEntries(sizes.map((size) => [`${prefix}-${size}`, `${codex}-${size}`]))

const controls = {
  ...sized("control-size", "--control-size", [
    "4xs",
    "3xs",
    "2xs",
    "xs",
    "sm",
    "md",
    "lg",
    "xl",
    "2xl",
    "3xl",
  ]),
  ...sized("control-gutter", "--control-gutter", ["2xs", "xs", "sm", "md", "lg", "xl"]),
  ...sized("control-icon", "--control-icon-size", ["xs", "sm", "md", "lg", "xl", "2xl"]),
  ...sized("control-radius", "--control-radius", ["sm", "md", "lg", "xl"]),
  ...sized("control-font", "--control-font-size", ["sm", "md", "lg"]),
}

const effects = {
  "shadow-sm": "--shadow-sm",
  "shadow-md": "--shadow-md",
  "shadow-lg": "--shadow-lg",
  "shadow-xl": "--shadow-xl",
  "shadow-hairline": "--shadow-hairline",
  "shadow-overlay": "--menu-box-shadow",
  // Native popover menus keep the same light drop shadow in both themes (measured on 26.1201).
  "shadow-menu":
    "0 0 0 0.5px var(--color-border-overlay, var(--color-border-subtle)), 0 4px 8px -2px rgb(0 0 0 / 0.1)",
  "shadow-tooltip": "--tooltip-box-shadow",
  "shadow-card": "--shadow-card",
  "shadow-dialog": "--shadow-xl-spread",
  "shadow-segmented-thumb": "--segmented-control-thumb-shadow",
  "shadow-switch-thumb": "--switch-thumb-shadow",
  "duration-fast": "--transition-duration-basic",
  "duration-moderate": "--transition-duration-moderate",
  "duration-slow": "--transition-duration-relaxed",
  "ease-basic": "--transition-ease-basic",
  "ease-out": "--ease-out",
  "ease-enter": "--cubic-enter",
  "ease-exit": "--cubic-exit",
  "ease-move": "--cubic-move",
} as const

/** Codex 26.1201.x: verified live on 26.1201.41126 (MSIX 26.1201.5006.0) on 2026-12-10. */
export const codex26_1201Theme: ThemeProfile = {
  name: "26.1201",
  source: "packages/codex-adapter/src/theme/codex-26.1201.ts",
  matches: (appVersion) => appVersion.startsWith("26.1201."),
  tokens: {
    ...colors,
    ...scale,
    ...controls,
    ...effects,
    ...Object.fromEntries(INTENT_COLORS.flatMap((color) => Object.entries(intent(color)))),
  },
}
