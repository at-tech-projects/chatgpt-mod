import { type ReactElement, type ReactNode, useEffect, useRef } from "react"

import { type Placement, usePopover } from "../internal/popover.ts"
import { bindTrigger, type TriggerProps } from "../internal/trigger.ts"
import { UiStyles } from "../styles/index.tsx"

export interface PopoverProps {
  readonly trigger: ReactElement<TriggerProps>
  readonly children: ReactNode
  /** Accessible name of the panel (role=dialog, non-modal). */
  readonly label: string
  readonly placement?: Placement | undefined
  readonly open?: boolean | undefined
  readonly onOpenChange?: ((open: boolean) => void) | undefined
}

/** Non-modal floating panel anchored to its trigger; closes on outside click and Escape. */
export const Popover = ({
  trigger,
  children,
  label,
  placement = "bottom-start",
  ...state
}: PopoverProps) => {
  const pop = usePopover(state)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (pop.open) panel.current?.focus()
  }, [pop.open])
  return (
    <>
      <UiStyles />
      {bindTrigger(trigger, pop, { haspopup: "dialog" })}
      <div
        {...pop.popoverProps}
        ref={(element) => {
          pop.popoverRef.current = element
          panel.current = element
        }}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        className="cgm-popover cgm-surface"
        data-kind="panel"
        data-placement={placement}
      >
        {pop.open ? children : null}
      </div>
    </>
  )
}
