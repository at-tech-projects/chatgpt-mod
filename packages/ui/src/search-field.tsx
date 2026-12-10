import { useRef } from "react"

import { useShortcut } from "./shortcut.ts"
import { colorTokens, cssVar } from "./tokens.ts"

export interface SearchFieldProps {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly placeholder?: string
  /** Focuses the field from anywhere, e.g. "mod+shift+f". */
  readonly shortcut?: string
  readonly label?: string
}

/** Search input following the Codex tokens; Escape clears it. */
export const SearchField = ({
  value,
  onChange,
  placeholder,
  shortcut,
  label,
}: SearchFieldProps) => {
  const input = useRef<HTMLInputElement>(null)
  useShortcut(shortcut ?? "", () => {
    input.current?.focus()
  })
  return (
    <input
      ref={input}
      type="search"
      aria-label={label ?? placeholder}
      placeholder={placeholder}
      value={value}
      onChange={(event) => {
        onChange(event.target.value)
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onChange("")
      }}
      style={{
        display: "block",
        boxSizing: "border-box",
        width: "calc(100% - 16px)",
        margin: "4px 8px 8px",
        padding: "6px 10px",
        borderRadius: 10,
        border: `1px solid ${cssVar(colorTokens.border)}`,
        background: "transparent",
        color: "inherit",
        font: "inherit",
        fontSize: 13,
        outline: "none",
      }}
    />
  )
}
