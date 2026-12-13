import type { ComponentPropsWithRef, ReactNode } from "react"

import { Icon, type IconGlyph } from "../display/icon.tsx"
import type { IconName } from "../display/icons.ts"
import { flag } from "../internal/cx.ts"
import { useControllable, useSafeId } from "../internal/state.ts"
import { UiStyles } from "../styles/index.tsx"

interface FieldBase {
  readonly label?: ReactNode | undefined
  /** Help text under the control, linked with aria-describedby. */
  readonly description?: ReactNode | undefined
  /** Error message; marks the control invalid. */
  readonly error?: ReactNode | undefined
  readonly value?: string | undefined
  readonly defaultValue?: string | undefined
  readonly onChange?: ((value: string) => void) | undefined
  readonly variant?: "outline" | "soft" | undefined
}

export interface TextFieldProps
  extends
    FieldBase,
    Omit<ComponentPropsWithRef<"input">, "size" | "value" | "defaultValue" | "onChange"> {
  readonly icon?: IconName | IconGlyph | undefined
  readonly size?: "sm" | "md" | "lg" | undefined
  /** Content after the input (unit, shortcut hint, button). */
  readonly suffix?: ReactNode | undefined
}

/** Label, description and error wiring shared by TextField and TextArea. */
const useField = (props: FieldBase) => {
  const id = useSafeId("cgm-field")
  const [value, setValue] = useControllable({
    value: props.value,
    defaultValue: props.defaultValue ?? "",
    onChange: props.onChange,
  })
  const hint = props.error ?? props.description
  return {
    id,
    value,
    setValue,
    controlProps: {
      id,
      "aria-invalid": props.error === undefined ? undefined : true,
      "aria-describedby": hint === undefined ? undefined : `${id}-hint`,
    },
    wrap: (control: ReactNode) => (
      <div className="cgm-field">
        <UiStyles />
        {props.label === undefined ? null : (
          <label className="cgm-field__label" htmlFor={id}>
            {props.label}
          </label>
        )}
        {control}
        {hint === undefined ? null : (
          <div
            id={`${id}-hint`}
            className="cgm-field__hint"
            data-error={flag(props.error !== undefined)}
          >
            {hint}
          </div>
        )}
      </div>
    ),
  }
}

/** Single-line text input with optional label, icon, description and error. */
export const TextField = (props: TextFieldProps) => {
  const {
    label,
    description,
    error,
    value: _v,
    defaultValue: _d,
    onChange: _c,
    variant,
    icon,
    size,
    suffix,
    disabled,
    ...input
  } = props
  const field = useField({
    label,
    description,
    error,
    value: props.value,
    defaultValue: props.defaultValue,
    onChange: props.onChange,
  })
  return field.wrap(
    <div
      className="cgm-input"
      data-variant={variant}
      data-size={size}
      data-invalid={flag(error !== undefined)}
      data-disabled={flag(disabled)}
    >
      {icon === undefined ? null : <Icon name={icon} />}
      <input
        {...input}
        {...field.controlProps}
        disabled={disabled}
        className="cgm-input__control"
        value={field.value}
        onChange={(event) => {
          field.setValue(event.target.value)
        }}
      />
      {suffix === undefined ? null : <span className="cgm-input__suffix">{suffix}</span>}
    </div>,
  )
}

export interface TextAreaProps
  extends
    FieldBase,
    Omit<ComponentPropsWithRef<"textarea">, "value" | "defaultValue" | "onChange"> {}

/** Multi-line text input, vertically resizable. */
export const TextArea = (props: TextAreaProps) => {
  const {
    label,
    description,
    error,
    value: _v,
    defaultValue: _d,
    onChange: _c,
    variant,
    disabled,
    rows = 3,
    ...area
  } = props
  const field = useField({
    label,
    description,
    error,
    value: props.value,
    defaultValue: props.defaultValue,
    onChange: props.onChange,
  })
  return field.wrap(
    <div
      className="cgm-input"
      data-variant={variant}
      data-invalid={flag(error !== undefined)}
      data-disabled={flag(disabled)}
    >
      <textarea
        {...area}
        {...field.controlProps}
        rows={rows}
        disabled={disabled}
        className="cgm-input__control"
        value={field.value}
        onChange={(event) => {
          field.setValue(event.target.value)
        }}
      />
    </div>,
  )
}
