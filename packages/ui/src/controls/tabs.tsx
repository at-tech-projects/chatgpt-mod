import type { ReactNode } from "react"

import { useRovingKeys } from "../internal/roving.ts"
import { definedOnly, useControllable, useSafeId } from "../internal/state.ts"
import { UiStyles } from "../styles/index.tsx"

export interface TabItem<V extends string> {
  readonly value: V
  readonly label: ReactNode
  readonly content: ReactNode
  readonly disabled?: boolean | undefined
}

export interface TabsProps<V extends string> {
  readonly items: ReadonlyArray<TabItem<V>>
  readonly value?: V | undefined
  readonly defaultValue?: V | undefined
  readonly onChange?: ((value: V) => void) | undefined
  readonly label: string
}

const tabId = (id: string, value: string) => `${id}-tab-${value.replaceAll(/\s/gu, "-")}`

const Tab = (props: {
  readonly id: string
  readonly value: string
  readonly selected: boolean
  readonly disabled: boolean | undefined
  readonly onSelect: () => void
  readonly children: ReactNode
}) => (
  <button
    id={tabId(props.id, props.value)}
    type="button"
    role="tab"
    aria-selected={props.selected}
    aria-controls={`${props.id}-panel`}
    tabIndex={props.selected ? 0 : -1}
    disabled={props.disabled}
    className="cgm-tabs__tab"
    onClick={props.onSelect}
  >
    {props.children}
  </button>
)

/** Tab list with one panel; arrow keys, Home and End move and activate tabs. */
export const Tabs = <V extends string>(props: TabsProps<V>) => {
  const [value, setValue] = useControllable<V | undefined>({
    value: props.value,
    defaultValue: props.defaultValue ?? props.items[0]?.value,
    onChange: definedOnly(props.onChange),
  })
  const id = useSafeId("cgm-tabs")
  const roving = useRovingKeys("[role=tab]")
  const active = props.items.find((item) => item.value === value)
  const tabs = props.items.map((item) => (
    <Tab
      key={item.value}
      id={id}
      value={item.value}
      selected={item.value === value}
      disabled={item.disabled}
      onSelect={() => {
        setValue(item.value)
      }}
    >
      {item.label}
    </Tab>
  ))
  return (
    <div className="cgm-tabs">
      <UiStyles />
      <div
        ref={roving.container}
        role="tablist"
        aria-label={props.label}
        className="cgm-tabs__list"
        onKeyDown={roving.onKeyDown}
      >
        {tabs}
      </div>
      {active === undefined ? null : (
        <div
          id={`${id}-panel`}
          role="tabpanel"
          aria-labelledby={tabId(id, active.value)}
          tabIndex={0}
          className="cgm-tabs__panel"
        >
          {active.content}
        </div>
      )}
    </div>
  )
}
