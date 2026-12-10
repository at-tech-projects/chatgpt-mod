import type { ComponentPropsWithoutRef, CSSProperties } from "react"

import { colorTokens, cssVar } from "./tokens.ts"

export interface ButtonProps extends ComponentPropsWithoutRef<"button"> {
  readonly tone?: "primary" | "secondary" | "ghost"
  readonly size?: "small" | "medium"
}

const base: CSSProperties = {
  borderRadius: 999,
  borderStyle: "solid",
  borderWidth: 1,
  cursor: "pointer",
  font: "inherit",
}

const tones: Record<NonNullable<ButtonProps["tone"]>, CSSProperties> = {
  primary: {
    background: cssVar(colorTokens.text),
    borderColor: "transparent",
    color: cssVar(colorTokens.surface),
  },
  secondary: {
    background: "transparent",
    borderColor: cssVar(colorTokens.border),
    color: cssVar(colorTokens.text),
  },
  ghost: {
    background: "transparent",
    borderColor: "transparent",
    color: cssVar(colorTokens.textSecondary),
  },
}

const sizes: Record<NonNullable<ButtonProps["size"]>, CSSProperties> = {
  small: { fontSize: 12, padding: "2px 10px" },
  medium: { fontSize: 13, padding: "6px 14px" },
}

/**
 * Placeholder button following the Codex tokens. The UI kit work replaces it with components
 * extracted from the app's design system (data-color / data-variant / data-size buttons).
 */
export const Button = ({
  tone = "secondary",
  size = "medium",
  type = "button",
  style,
  ...props
}: ButtonProps) => (
  <button
    {...props}
    type={type}
    data-chatgpt-mod-button=""
    data-tone={tone}
    data-size={size}
    style={{ ...base, ...tones[tone], ...sizes[size], ...style }}
  />
)
