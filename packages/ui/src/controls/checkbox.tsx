import { type ReactNode, useEffect, useRef } from "react"

import { Icon } from "../display/icon.tsx"
import { flag } from "../internal/cx.ts"
import { useControllable, useSafeId } from "../internal/state.ts"
import { UiStyles } from "../styles/index.tsx"

export interface CheckboxProps {
  readonly checked?: boolean | undefined
  readonly defaultChecked?: boolean | undefined
  readonly onCheckedChange?: ((checked: boolean) => void) | undefined
  /** Mixed state ("some selected"); cleared by the next click. */
  readonly indeterminate?: boolean | undefined
  readonly children?: ReactNode | undefined
  readonly description?: ReactNode | undefined
  readonly "aria-label"?: string | undefined
  readonly disabled?: boolean | undefined
}

/** Native checkbox restyled like Codex, with optional label and description. */
export const Checkbox = (props: CheckboxProps) => {
  const [checked, setChecked] = useControllable({
    value: props.checked,
    defaultValue: props.defaultChecked ?? false,
    onChange: props.onCheckedChange,
  })
  const input = useRef<HTMLInputElement>(null)
  const id = useSafeId("cgm-checkbox")
  const indeterminate = props.indeterminate === true
  useEffect(() => {
    if (input.current !== null) input.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <label className="cgm-checkbox" data-disabled={flag(props.disabled)}>
      <UiStyles />
      <span className="cgm-checkbox__box">
        <input
          ref={input}
          type="checkbox"
          className="cgm-checkbox__input"
          checked={checked}
          disabled={props.disabled}
          aria-label={props["aria-label"]}
          aria-labelledby={props.children === undefined ? undefined : `${id}-label`}
          aria-describedby={props.description === undefined ? undefined : `${id}-description`}
          onChange={(event) => {
            setChecked(event.target.checked)
          }}
        />
        {indeterminate ? <Icon name="minus" /> : checked ? <Icon name="check" /> : null}
      </span>
      {props.children === undefined && props.description === undefined ? null : (
        <span className="cgm-checkbox__text">
          <span id={`${id}-label`}>{props.children}</span>
          {props.description === undefined ? null : (
            <span id={`${id}-description`} className="cgm-checkbox__description">
              {props.description}
            </span>
          )}
        </span>
      )}
    </label>
  )
}
