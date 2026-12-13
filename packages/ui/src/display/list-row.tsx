import type { MouseEvent, ReactNode } from "react"

import { Icon, type IconGlyph } from "./icon.tsx"
import type { IconName } from "./icons.ts"
import { flag } from "../internal/cx.ts"
import { UiStyles } from "../styles/index.tsx"

export interface ListRowProps {
  readonly label: ReactNode
  readonly description?: ReactNode | undefined
  readonly icon?: IconName | IconGlyph | undefined
  /** Right-aligned text (count, date, shortcut). */
  readonly meta?: ReactNode | undefined
  /** Buttons on the right (IconButton size "xs"…). */
  readonly actions?: ReactNode | undefined
  /** Show `actions` only on hover or focus, like Codex sidebar rows. */
  readonly revealActions?: boolean | undefined
  /** Current item (aria-current), highlighted like the active chat or settings page. */
  readonly selected?: boolean | undefined
  /** Strong text for a group heading without marking it as selected. */
  readonly emphasis?: boolean | undefined
  readonly density?: "default" | "compact" | undefined
  readonly disabled?: boolean | undefined
  /** Makes the row a button. */
  readonly onClick?: ((event: MouseEvent<HTMLElement>) => void) | undefined
}

const RowBody = (props: ListRowProps) => (
  <>
    {props.icon === undefined ? null : (
      <span className="cgm-row__icon">
        <Icon name={props.icon} />
      </span>
    )}
    <span className="cgm-row__text">
      <span className="cgm-row__label">{props.label}</span>
      {props.description === undefined ? null : (
        <span className="cgm-row__description">{props.description}</span>
      )}
    </span>
    {props.meta === undefined ? null : <span className="cgm-row__meta">{props.meta}</span>}
  </>
)

/**
 * A row of a list or sidebar (Codex nav row: 30px, 10px radius, icon + label). Interactive rows
 * are buttons; actions stay separate buttons so the row never nests interactive elements.
 */
export const ListRow = (props: ListRowProps) => {
  const common = {
    className: "cgm-row",
    "data-density": props.density,
    "data-emphasis": flag(props.emphasis),
    "data-disabled": flag(props.disabled),
    "aria-current": props.selected === true ? ("true" as const) : undefined,
  }
  const actions =
    props.actions === undefined ? null : (
      <span className="cgm-row__actions" data-reveal={flag(props.revealActions)}>
        {props.actions}
      </span>
    )
  if (props.onClick === undefined) {
    return (
      <div {...common}>
        <UiStyles />
        <RowBody {...props} />
        {actions}
      </div>
    )
  }
  const button = (
    <button
      type="button"
      {...common}
      data-interactive={actions === null ? "" : undefined}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <RowBody {...props} />
    </button>
  )
  if (actions === null) {
    return (
      <>
        <UiStyles />
        {button}
      </>
    )
  }
  return (
    <div className="cgm-row-group" data-selected={flag(props.selected)}>
      <UiStyles />
      {button}
      {actions}
    </div>
  )
}
