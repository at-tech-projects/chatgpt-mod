import {
  cloneElement,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type Ref,
} from "react"

/** Props the kit adds to a trigger element (a Button, IconButton or native button). */
export interface TriggerProps {
  readonly ref?: Ref<HTMLButtonElement> | undefined
  readonly style?: CSSProperties | undefined
  readonly onClick?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined
  readonly onKeyDown?: ((event: KeyboardEvent<HTMLButtonElement>) => void) | undefined
  readonly "aria-haspopup"?: "menu" | "listbox" | "dialog" | boolean | undefined
  readonly "aria-expanded"?: boolean | undefined
  readonly "aria-controls"?: string | undefined
  readonly popoverTarget?: string | undefined
}

interface PopoverTrigger {
  readonly triggerRef: { current: HTMLElement | null }
  readonly triggerProps: {
    readonly style: CSSProperties
    readonly onKeyDown: (event: KeyboardEvent) => void
    readonly "aria-expanded": boolean
    readonly "aria-controls": string
    readonly popoverTarget?: string
  }
  readonly toggleFromClick: () => void
}

/** Wires a trigger element to a popover: ARIA state, anchor name, click and key handlers. */
export const bindTrigger = (
  trigger: ReactElement<TriggerProps>,
  pop: PopoverTrigger,
  options: {
    readonly haspopup: "menu" | "listbox" | "dialog"
    readonly onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void
  },
) => {
  const own = trigger.props
  return cloneElement(trigger, {
    ...pop.triggerProps,
    ref: (element: HTMLButtonElement | null) => {
      pop.triggerRef.current = element
    },
    "aria-haspopup": options.haspopup,
    style: { ...own.style, ...pop.triggerProps.style },
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      own.onClick?.(event)
      pop.toggleFromClick()
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      own.onKeyDown?.(event)
      pop.triggerProps.onKeyDown(event)
      options.onKeyDown?.(event)
    },
  })
}
