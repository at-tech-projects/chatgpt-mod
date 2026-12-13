import type { ComponentPropsWithRef, ReactNode } from "react"

import { Icon, type IconGlyph } from "../display/icon.tsx"
import type { IconName } from "../display/icons.ts"
import { cx, flag } from "../internal/cx.ts"
import { type NativeButtonHost, useKitDefaults, useNativeButton } from "../internal/host.ts"
import { NativeButton, plainText } from "./native-button.tsx"
import { Spinner } from "../display/spinner.tsx"
import { UiStyles } from "../styles/index.tsx"
import type { IntentColor, IntentVariant } from "../theme/intents.ts"
import { Tooltip } from "../overlays/tooltip.tsx"

export type ButtonSize = "3xs" | "2xs" | "xs" | "sm" | "md" | "lg" | "xl" | "2xl" | "3xl"

export interface ButtonProps extends Omit<ComponentPropsWithRef<"button">, "color"> {
  /** Codex palette: primary, secondary (default), danger, success, warning, info, discovery, caution. */
  readonly color?: IntentColor | undefined
  /** solid, soft (default), outline or ghost. */
  readonly variant?: IntentVariant | undefined
  /** Height from 20px (3xs) to 44px (3xl); md (28px) by default, like Codex. */
  readonly size?: ButtonSize | undefined
  /** Rounded ends; defaults to the host's button shape (square ends outside an app). */
  readonly pill?: boolean | undefined
  /** Full width. */
  readonly block?: boolean | undefined
  readonly icon?: IconName | IconGlyph | undefined
  readonly trailingIcon?: IconName | IconGlyph | undefined
  /** Shows a spinner, keeps the width, and ignores clicks. */
  readonly loading?: boolean | undefined
  /** Pressed or current state (toolbar toggles, nav buttons). */
  readonly selected?: boolean | undefined
  readonly iconSize?: "sm" | "md" | "lg" | undefined
  /** Internal: square button with an icon only (see IconButton). */
  readonly uniform?: boolean | undefined
}

const content = (props: ButtonProps, children: ReactNode) => (
  <span className="cgm-button__label">
    {props.icon === undefined ? null : <Icon name={props.icon} />}
    {children}
    {props.trailingIcon === undefined ? null : <Icon name={props.trailingIcon} />}
  </span>
)

/**
 * The host's own button when the core provides one (opt-in, docs/adr/0016) and the content is
 * plain text; otherwise the kit's button.
 */
const nativeFor = (props: ButtonProps, host: NativeButtonHost | undefined) => {
  if (host === undefined || props.icon !== undefined || props.trailingIcon !== undefined) {
    return null
  }
  const text = plainText(props.children)
  if (text === undefined) return null
  const {
    color = "secondary",
    variant = "soft",
    size = "md",
    pill,
    block,
    loading,
    selected,
    iconSize,
    uniform,
    type = "button",
    icon: _icon,
    trailingIcon: _trailing,
    children: _children,
    ...dom
  } = props
  return (
    <NativeButton
      host={host}
      props={{
        color,
        variant,
        size,
        pill: pill === true,
        block: block === true,
        uniform: uniform === true,
        selected: selected === true,
        loading: loading === true,
        iconSize,
        text,
        dom: { ...dom, type },
      }}
    />
  )
}

/** Button with the variants, sizes and states of the Codex design system. */
export const Button = (props: ButtonProps) => {
  const { buttonPill } = useKitDefaults()
  const resolved = { ...props, pill: props.pill ?? buttonPill }
  return nativeFor(resolved, useNativeButton()) ?? <KitButton {...resolved} />
}

const KitButton = (props: ButtonProps) => {
  const {
    color = "secondary",
    variant = "soft",
    size = "md",
    pill,
    block,
    icon: _icon,
    trailingIcon: _trailing,
    loading = false,
    selected,
    iconSize,
    uniform,
    type = "button",
    className,
    children,
    onClick,
    ...rest
  } = props
  return (
    <>
      <UiStyles />
      <button
        {...rest}
        type={type}
        className={cx("cgm-button", "cgm-intent", className)}
        data-color={color}
        data-variant={variant}
        data-size={size}
        data-icon-size={iconSize}
        data-pill={flag(pill)}
        data-block={flag(block)}
        data-uniform={flag(uniform)}
        data-selected={flag(selected)}
        data-loading={flag(loading)}
        aria-busy={loading || undefined}
        onClick={loading ? undefined : onClick}
      >
        {content(props, children)}
        {loading ? (
          <span className="cgm-button__loader">
            <Spinner size={14} />
          </span>
        ) : null}
      </button>
    </>
  )
}

export interface IconButtonProps extends Omit<
  ButtonProps,
  "children" | "icon" | "trailingIcon" | "uniform" | "block"
> {
  readonly icon: IconName | IconGlyph
  /** Accessible name, also shown as tooltip unless `tooltip` is false or another text. */
  readonly label: string
  readonly tooltip?: boolean | string | undefined
  /** Shortcut displayed in the tooltip, e.g. "mod+k". */
  readonly shortcut?: string | undefined
}

/** Square icon button (ghost, pill, 28px by default) with a tooltip, as in the Codex toolbars. */
export const IconButton = ({
  icon,
  label,
  tooltip = true,
  shortcut,
  variant = "ghost",
  pill = true,
  iconSize = "sm",
  ...rest
}: IconButtonProps) => {
  const button = (
    <Button
      {...rest}
      variant={variant}
      pill={pill}
      iconSize={iconSize}
      uniform
      icon={icon}
      aria-label={label}
    />
  )
  if (tooltip === false) return button
  return (
    <Tooltip content={tooltip === true ? label : tooltip} shortcut={shortcut}>
      {button}
    </Tooltip>
  )
}
