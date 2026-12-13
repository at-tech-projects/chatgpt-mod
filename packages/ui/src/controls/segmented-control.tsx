import type { ReactNode } from "react"

import { Icon, type IconGlyph } from "../display/icon.tsx"
import type { IconName } from "../display/icons.ts"
import { flag } from "../internal/cx.ts"
import { useRovingKeys } from "../internal/roving.ts"
import { definedOnly, useControllable } from "../internal/state.ts"
import { UiStyles } from "../styles/index.tsx"

export interface SegmentOption<V extends string> {
  readonly value: V
  readonly label: ReactNode
  readonly icon?: IconName | IconGlyph | undefined
  /** Accessible name when the segment only shows an icon. */
  readonly "aria-label"?: string | undefined
  readonly disabled?: boolean | undefined
}

export interface SegmentedControlProps<V extends string> {
  readonly options: ReadonlyArray<SegmentOption<V>>
  readonly value?: V | undefined
  readonly defaultValue?: V | undefined
  readonly onChange?: ((value: V) => void) | undefined
  readonly label: string
  readonly block?: boolean | undefined
}

/** Exclusive choice between a few options (role=radiogroup); arrow keys move and select. */
export const SegmentedControl = <V extends string>(props: SegmentedControlProps<V>) => {
  const [value, setValue] = useControllable<V | undefined>({
    value: props.value,
    defaultValue: props.defaultValue ?? props.options[0]?.value,
    onChange: definedOnly(props.onChange),
  })
  const roving = useRovingKeys("[role=radio]")
  return (
    <div
      ref={roving.container}
      role="radiogroup"
      aria-label={props.label}
      className="cgm-segmented"
      data-block={flag(props.block)}
      onKeyDown={roving.onKeyDown}
    >
      <UiStyles />
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          aria-label={option["aria-label"]}
          tabIndex={option.value === value ? 0 : -1}
          disabled={option.disabled}
          className="cgm-segmented__option"
          onClick={() => {
            setValue(option.value)
          }}
        >
          {option.icon === undefined ? null : <Icon name={option.icon} />}
          {option.label}
        </button>
      ))}
    </div>
  )
}
