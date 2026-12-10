import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
} from "react"

import { activeElementIn, directionOf, focusables, step, typeahead } from "./focus.ts"
import type { Placement, usePopover } from "./popover.ts"

type Edge = "first" | "last"

interface ListNavigation {
  readonly list: RefObject<HTMLElement | null>
  readonly open: boolean
  /** Selector of the items (menu items, options). */
  readonly items: string
  readonly onTab: () => void
}

const targetFor = (
  event: KeyboardEvent,
  items: ReadonlyArray<HTMLElement>,
  current: HTMLElement | undefined,
) => {
  const direction = directionOf(event.key, "vertical")
  if (direction !== undefined) return step(items, current, direction)
  const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
  return printable ? typeahead(items, current, event.key) : undefined
}

/**
 * Keyboard model of menus and listboxes: focus goes to the selected (or first/last) item when
 * the list opens; arrows, Home/End and typeahead move it; Tab closes the list.
 */
export const useListNavigation = ({ list, open, items, onTab }: ListNavigation) => {
  const edge = useRef<Edge>("first")
  useEffect(() => {
    if (!open) return
    const all = focusables(list.current, items)
    const selected = all.find((item) => item.getAttribute("aria-selected") === "true")
    ;(edge.current === "last" ? all.at(-1) : (selected ?? all[0]))?.focus()
    edge.current = "first"
  }, [open, list, items])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab") onTab()
    const target = targetFor(event, focusables(list.current, items), activeElementIn(list.current))
    if (target === undefined) return
    event.preventDefault()
    target.focus()
  }
  const openFrom = (key: string) => {
    edge.current = key === "ArrowUp" ? "last" : "first"
  }
  return { onKeyDown, openFrom }
}

interface FloatingListProps {
  readonly pop: ReturnType<typeof usePopover>
  readonly list: RefObject<HTMLElement | null>
  readonly role: "menu" | "listbox"
  readonly label: string | undefined
  readonly placement: Placement | "point"
  readonly style?: CSSProperties | undefined
  readonly onKeyDown: (event: KeyboardEvent) => void
  readonly children: ReactNode
}

/** The floating surface of a menu or listbox; its content renders only while open. */
export const FloatingList = ({
  pop,
  list,
  role,
  label,
  placement,
  style,
  onKeyDown,
  children,
}: FloatingListProps) => (
  <div
    {...pop.popoverProps}
    ref={(element) => {
      pop.popoverRef.current = element
      list.current = element
    }}
    role={role}
    aria-label={label}
    className="cgm-popover cgm-surface"
    data-placement={placement}
    style={{ ...pop.popoverProps.style, ...style }}
    onKeyDown={(event) => {
      pop.popoverProps.onKeyDown(event)
      onKeyDown(event)
    }}
  >
    {pop.open ? children : null}
  </div>
)
