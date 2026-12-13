import { useRef } from "react"

import { IconButton } from "../controls/button.tsx"
import { useShortcut } from "../controls/shortcut.ts"
import { Icon } from "../display/icon.tsx"
import { UiStyles } from "../styles/index.tsx"

export interface SearchFieldProps {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly placeholder?: string | undefined
  /** Focuses the field from anywhere, e.g. "mod+shift+f". */
  readonly shortcut?: string | undefined
  readonly label?: string | undefined
}

/**
 * Pill search field of the Codex sidebars (Settings search): Escape clears it, a clear button
 * appears when it has text, and `shortcut` focuses it. Inset by 8px like sidebar content.
 */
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
    input.current?.select()
  })
  return (
    <div className="cgm-input cgm-search" data-shape="pill">
      <UiStyles />
      <Icon name="search" />
      <input
        ref={input}
        type="search"
        className="cgm-input__control"
        aria-label={label ?? placeholder ?? "Search"}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChange(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.preventDefault()
            onChange("")
          }
        }}
      />
      {value === "" ? null : (
        <IconButton
          icon="close"
          label="Clear"
          size="2xs"
          tooltip={false}
          onClick={() => {
            onChange("")
            input.current?.focus()
          }}
        />
      )}
    </div>
  )
}
