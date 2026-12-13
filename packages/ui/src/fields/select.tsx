import { type ReactNode, useRef } from "react"

import { Button, type ButtonSize } from "../controls/button.tsx"
import { Icon, type IconGlyph } from "../display/icon.tsx"
import type { IconName } from "../display/icons.ts"
import { FloatingList, useListNavigation } from "../internal/floating.tsx"
import { focusOnPointer } from "../internal/focus.ts"
import { type Placement, usePopover } from "../internal/popover.ts"
import { definedOnly, useControllable } from "../internal/state.ts"
import { bindTrigger } from "../internal/trigger.ts"
import { UiStyles } from "../styles/index.tsx"

export interface SelectOption<V extends string> {
  readonly value: V
  readonly label: ReactNode
  readonly description?: ReactNode | undefined
  readonly icon?: IconName | IconGlyph | undefined
  readonly disabled?: boolean | undefined
}

export interface SelectProps<V extends string> {
  readonly options: ReadonlyArray<SelectOption<V>>
  readonly value?: V | undefined
  readonly defaultValue?: V | undefined
  readonly onChange?: ((value: V) => void) | undefined
  /** Accessible name of the control (a Settings row usually shows it visually). */
  readonly label: string
  readonly placeholder?: string | undefined
  /** "toolbar" (default): bordered button of the Codex Settings page; "ghost": borderless. */
  readonly variant?: "toolbar" | "ghost" | undefined
  readonly size?: ButtonSize | undefined
  readonly placement?: Placement | undefined
  readonly disabled?: boolean | undefined
}

const OptionRow = <V extends string>(props: {
  readonly option: SelectOption<V>
  readonly selected: boolean
  readonly onChoose: () => void
}) => (
  <button
    type="button"
    role="option"
    tabIndex={-1}
    aria-selected={props.selected}
    aria-disabled={props.option.disabled === true || undefined}
    className="cgm-menu-item"
    onPointerMove={focusOnPointer}
    onClick={() => {
      if (props.option.disabled !== true) props.onChoose()
    }}
  >
    {props.option.icon === undefined ? null : <Icon name={props.option.icon} />}
    <span className="cgm-menu-item__label">
      {props.option.label}
      {props.option.description === undefined ? null : (
        <span className="cgm-menu-item__description">{props.option.description}</span>
      )}
    </span>
    {props.selected ? <Icon name="check" className="cgm-menu-item__check" /> : null}
  </button>
)

/** Select-only combobox: a button showing the value and a listbox of options. */
export const Select = <V extends string>(props: SelectProps<V>) => {
  const [value, setValue] = useControllable<V | undefined>({
    value: props.value,
    defaultValue: props.defaultValue,
    onChange: definedOnly(props.onChange),
  })
  const pop = usePopover({})
  const list = useRef<HTMLElement>(null)
  const nav = useListNavigation({
    list,
    open: pop.open,
    items: "[role=option]",
    onTab: () => {
      pop.close()
    },
  })
  const selected = props.options.find((option) => option.value === value)
  const trigger = selectTrigger(props, selected)
  return (
    <>
      <UiStyles />
      {bindTrigger(trigger, pop, { haspopup: "listbox", onKeyDown: openOnArrows(pop.setOpen) })}
      <FloatingList
        pop={pop}
        list={list}
        role="listbox"
        label={props.label}
        placement={props.placement ?? "bottom-end"}
        onKeyDown={nav.onKeyDown}
      >
        {props.options.map((option) => (
          <OptionRow
            key={option.value}
            option={option}
            selected={option.value === value}
            onChoose={() => {
              setValue(option.value)
              pop.close(true)
            }}
          />
        ))}
      </FloatingList>
    </>
  )
}

/** The combobox button showing the current value. */
const openOnArrows =
  (setOpen: (open: boolean) => void) =>
  (event: { readonly key: string; readonly preventDefault: () => void }) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    event.preventDefault()
    setOpen(true)
  }

const selectTrigger = <V extends string>(
  props: SelectProps<V>,
  selected: SelectOption<V> | undefined,
) => (
  <Button
    className="cgm-select"
    variant={props.variant === "ghost" ? "ghost" : "soft"}
    data-variant-look={props.variant ?? "toolbar"}
    size={props.size}
    pill={false}
    disabled={props.disabled}
    role="combobox"
    aria-label={props.label}
    icon={selected?.icon}
    trailingIcon="chevron-down"
  >
    <span className="cgm-select__value" data-placeholder={selected === undefined ? "" : undefined}>
      {selected?.label ?? props.placeholder ?? ""}
    </span>
  </Button>
)
