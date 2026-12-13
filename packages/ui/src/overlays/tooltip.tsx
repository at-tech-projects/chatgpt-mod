import {
  cloneElement,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react"

import { Kbd } from "../display/kbd.tsx"
import { type Placement, usePopover } from "../internal/popover.ts"
import { UiStyles } from "../styles/index.tsx"

interface TriggerProps {
  readonly style?: CSSProperties | undefined
  readonly "aria-label"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly onPointerEnter?: ((event: PointerEvent<HTMLElement>) => void) | undefined
  readonly onPointerLeave?: ((event: PointerEvent<HTMLElement>) => void) | undefined
  readonly onPointerDown?: ((event: PointerEvent<HTMLElement>) => void) | undefined
  readonly onFocus?: ((event: FocusEvent<HTMLElement>) => void) | undefined
  readonly onBlur?: ((event: FocusEvent<HTMLElement>) => void) | undefined
  readonly onKeyDown?: ((event: KeyboardEvent<HTMLElement>) => void) | undefined
}

export interface TooltipProps {
  readonly content: ReactNode
  readonly shortcut?: string | undefined
  readonly placement?: Placement | undefined
  /** One element accepting pointer, focus and style props (Button, IconButton, …). */
  readonly children: ReactElement<TriggerProps>
}

const chain =
  <E,>(first: ((event: E) => void) | undefined, second: (event: E) => void) =>
  (event: E) => {
    first?.(event)
    second(event)
  }

/** Hover/focus label shown above its trigger after a short delay, in the top layer. */
export const Tooltip = ({ content, shortcut, placement = "top", children }: TooltipProps) => {
  const pop = usePopover({ mode: "manual" })
  const own = children.props
  const show = () => {
    pop.setOpen(true)
  }
  const hide = () => {
    pop.setOpen(false)
  }
  const sameAsName = typeof content === "string" && own["aria-label"] === content
  const trigger = cloneElement(children, {
    style: { ...own.style, ...pop.triggerProps.style },
    "aria-describedby": sameAsName ? own["aria-describedby"] : pop.id,
    onPointerEnter: chain(own.onPointerEnter, show),
    onPointerLeave: chain(own.onPointerLeave, hide),
    onPointerDown: chain(own.onPointerDown, hide),
    onFocus: chain(own.onFocus, show),
    onBlur: chain(own.onBlur, hide),
    onKeyDown: chain(own.onKeyDown, (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Escape") hide()
    }),
  })
  return (
    <>
      <UiStyles />
      {trigger}
      <div
        {...pop.popoverProps}
        ref={(element) => {
          pop.popoverRef.current = element
        }}
        role="tooltip"
        className="cgm-popover cgm-tooltip"
        data-placement={placement}
      >
        {content}
        {shortcut === undefined ? null : <Kbd keys={shortcut} />}
      </div>
    </>
  )
}
