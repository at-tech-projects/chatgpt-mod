import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  type ToggleEvent,
  useCallback,
  useEffect,
  useRef,
} from "react"

import { useControllable, useSafeId } from "./state.ts"

/** Chromium (owl) has the Popover API; test DOMs such as Happy DOM do not. */
const supportsPopover = () =>
  typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function"

export type Placement =
  | "bottom-start"
  | "bottom-end"
  | "bottom"
  | "top-start"
  | "top-end"
  | "top"
  | "right"
  | "left"

export interface PopoverOptions {
  readonly open?: boolean | undefined
  readonly defaultOpen?: boolean | undefined
  readonly onOpenChange?: ((open: boolean) => void) | undefined
  /** "auto": light dismiss (menus, selects); "manual": the caller decides (tooltips, toasts). */
  readonly mode?: "auto" | "manual" | undefined
}

const contains = (element: HTMLElement | null, target: EventTarget | null) =>
  target instanceof Node && element?.contains(target) === true

/** Mirrors the React state on the native popover (top layer). */
const useNativeSync = (open: boolean, native: boolean, popover: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const element = popover.current
    if (!native || element === null) return
    const shown = element.matches(":popover-open")
    if (open && !shown) element.showPopover()
    if (!open && shown) element.hidePopover()
  }, [open, native, popover])
}

/** Closes on outside pointer down where the native light dismiss is unavailable. */
const useFallbackDismiss = (
  active: boolean,
  trigger: RefObject<HTMLElement | null>,
  popover: RefObject<HTMLElement | null>,
  close: () => void,
) => {
  useEffect(() => {
    const doc = popover.current?.ownerDocument
    if (!active || doc === undefined) return
    const onPointerDown = (event: PointerEvent) => {
      if (!contains(popover.current, event.target) && !contains(trigger.current, event.target))
        close()
    }
    doc.addEventListener("pointerdown", onPointerDown, true)
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown, true)
    }
  }, [active, trigger, popover, close])
}

/**
 * Floating layer shown in the browser top layer (native popover) and placed next to its trigger
 * with CSS anchor positioning: no portal, so it inherits the theme of where it is rendered.
 * Escape closes it and returns focus to the trigger.
 */
export const usePopover = (options: PopoverOptions) => {
  const [open, setOpen] = useControllable({
    value: options.open,
    defaultValue: options.defaultOpen ?? false,
    onChange: options.onOpenChange,
  })
  const id = useSafeId("cgm-pop")
  const native = supportsPopover()
  const mode = options.mode ?? "auto"
  const triggerRef = useRef<HTMLElement>(null)
  const popoverRef = useRef<HTMLElement>(null)
  const close = useCallback(
    (restoreFocus = false) => {
      setOpen(false)
      if (restoreFocus) triggerRef.current?.focus()
    },
    [setOpen],
  )
  useNativeSync(open, native, popoverRef)
  useFallbackDismiss(!native && open && mode === "auto", triggerRef, popoverRef, close)
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return
    event.preventDefault()
    event.stopPropagation()
    close(true)
  }
  return {
    open,
    setOpen,
    close,
    id,
    triggerRef,
    popoverRef,
    ...bindings({ id, open, native, mode, setOpen, onKeyDown }),
  }
}

interface BindingState {
  readonly id: string
  readonly open: boolean
  readonly native: boolean
  readonly mode: "auto" | "manual"
  readonly setOpen: (open: boolean) => void
  readonly onKeyDown: (event: KeyboardEvent) => void
}

/** Props for the trigger (anchor, ARIA, native invoker) and the popover element. */
const bindings = ({ id, open, native, mode, setOpen, onKeyDown }: BindingState) => {
  const anchorName = `--${id}`
  return {
    triggerProps: {
      "aria-expanded": open,
      "aria-controls": id,
      style: { anchorName } satisfies CSSProperties,
      onKeyDown,
      ...(native && mode === "auto" ? { popoverTarget: id } : {}),
    },
    popoverProps: {
      id,
      popover: native ? mode : undefined,
      hidden: native ? undefined : !open,
      style: { positionAnchor: anchorName } satisfies CSSProperties,
      onKeyDown,
      onToggle: (event: ToggleEvent) => {
        const isOpen = event.newState === "open"
        if (isOpen !== open) setOpen(isOpen)
      },
    },
    /** Toggle for triggers without a native invoker relation (fallback DOMs). */
    toggleFromClick: () => {
      if (!native) setOpen(!open)
    },
  }
}
