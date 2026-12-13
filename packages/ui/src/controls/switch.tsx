import type { ReactNode } from "react"

import { useControllable } from "../internal/state.ts"
import { UiStyles } from "../styles/index.tsx"

export interface SwitchProps {
  readonly checked?: boolean | undefined
  readonly defaultChecked?: boolean | undefined
  readonly onCheckedChange?: ((checked: boolean) => void) | undefined
  /** Visible label next to the switch; without it, provide `aria-label`. */
  readonly children?: ReactNode | undefined
  readonly "aria-label"?: string | undefined
  readonly "aria-labelledby"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly disabled?: boolean | undefined
  readonly size?: "sm" | "md" | undefined
}

/** On/off toggle (role=switch) with the Codex track and thumb. */
export const Switch = (props: SwitchProps) => {
  const [checked, setChecked] = useControllable({
    value: props.checked,
    defaultValue: props.defaultChecked ?? false,
    onChange: props.onCheckedChange,
  })
  return (
    <>
      <UiStyles />
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={props["aria-label"]}
        aria-labelledby={props["aria-labelledby"]}
        aria-describedby={props["aria-describedby"]}
        disabled={props.disabled}
        className="cgm-switch"
        data-size={props.size}
        onClick={() => {
          setChecked(!checked)
        }}
      >
        <span className="cgm-switch__track" aria-hidden="true">
          <span className="cgm-switch__thumb" />
        </span>
        {props.children}
      </button>
    </>
  )
}
