import { type ReactElement, type ReactNode, use } from "react"

import { Icon, type IconGlyph } from "../display/icon.tsx"
import type { IconName } from "../display/icons.ts"
import { formatShortcut } from "../display/kbd.tsx"
import { focusOnPointer } from "../internal/focus.ts"
import { MenuContext, MenuRoot, useMenu } from "../internal/menu.tsx"
import type { Placement } from "../internal/popover.ts"
import { bindTrigger, type TriggerProps } from "../internal/trigger.ts"

export interface MenuProps {
  /** The element that opens the menu (Button, IconButton…). */
  readonly trigger: ReactElement<TriggerProps>
  readonly children: ReactNode
  readonly label?: string | undefined
  readonly placement?: Placement | undefined
  readonly open?: boolean | undefined
  readonly onOpenChange?: ((open: boolean) => void) | undefined
}

/** Dropdown menu (role=menu) anchored to its trigger; items close it when selected. */
export const Menu = ({
  trigger,
  children,
  label,
  placement = "bottom-start",
  ...state
}: MenuProps) => {
  const menu = useMenu("[role=menuitem],[role=menuitemcheckbox]", state)
  const boundTrigger = bindTrigger(trigger, menu.pop, {
    haspopup: "menu",
    onKeyDown: (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
      event.preventDefault()
      menu.openFrom(event.key)
      menu.pop.setOpen(true)
    },
  })
  return (
    <MenuRoot menu={menu} trigger={boundTrigger} label={label} placement={placement}>
      {children}
    </MenuRoot>
  )
}

export interface MenuItemProps {
  readonly children: ReactNode
  readonly icon?: IconName | IconGlyph | undefined
  readonly description?: ReactNode | undefined
  /** Shortcut shown on the right, e.g. "mod+," (informative: the item does not register it). */
  readonly shortcut?: string | undefined
  readonly tone?: "default" | "danger" | undefined
  readonly disabled?: boolean | undefined
  /** Makes the item a checkbox item (role=menuitemcheckbox) with a check mark. */
  readonly checked?: boolean | undefined
  /** Keeps the menu open after selection (useful for checkbox items). */
  readonly keepOpen?: boolean | undefined
  readonly onSelect?: (() => void) | undefined
}

/** An action in a Menu or ContextMenu. */
export const MenuItem = (props: MenuItemProps) => {
  const menu = use(MenuContext)
  const { checked, disabled = false } = props
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      tabIndex={-1}
      className="cgm-menu-item"
      data-tone={props.tone}
      onPointerMove={focusOnPointer}
      onClick={() => {
        if (disabled) return
        props.onSelect?.()
        if (props.keepOpen !== true) menu?.close()
      }}
    >
      {props.icon === undefined ? null : <Icon name={props.icon} />}
      <span className="cgm-menu-item__label">
        {props.children}
        {props.description === undefined ? null : (
          <span className="cgm-menu-item__description">{props.description}</span>
        )}
      </span>
      {props.shortcut === undefined ? null : (
        <span className="cgm-menu-item__meta">{formatShortcut(props.shortcut)}</span>
      )}
      {checked === true ? <Icon name="check" className="cgm-menu-item__check" /> : null}
    </button>
  )
}

export const MenuSeparator = () => <div role="separator" className="cgm-menu-separator" />

/** Non-interactive heading inside a menu. */
export const MenuLabel = ({ children }: { readonly children: ReactNode }) => (
  <div role="presentation" className="cgm-menu-label">
    {children}
  </div>
)
