/**
 * CSS custom properties defined by the Codex renderer. Components read them so they follow the
 * app theme (light/dark) without shipping their own palette. Inventory: docs/specs/ui-kit.md.
 */
export const colorTokens = {
  text: "--color-text",
  textSecondary: "--color-text-secondary",
  textTertiary: "--color-text-tertiary",
  surface: "--color-surface",
  surfaceElevated: "--color-surface-elevated",
  border: "--color-border",
  ring: "--color-ring",
} as const

export type ColorToken = (typeof colorTokens)[keyof typeof colorTokens]

export const cssVar = (token: ColorToken, fallback?: string) =>
  fallback === undefined ? `var(${token})` : `var(${token}, ${fallback})`
