import { type KeyboardEvent, useRef } from "react"

import { activeElementIn, directionOf, focusables, step } from "./focus.ts"

/** Arrow keys (and Home/End) move focus along a row of tabs or radios and activate it. */
export const useRovingKeys = (selector: string) => {
  const container = useRef<HTMLDivElement>(null)
  const onKeyDown = (event: KeyboardEvent) => {
    const direction = directionOf(event.key, "horizontal") ?? directionOf(event.key, "vertical")
    if (direction === undefined) return
    const items = focusables(container.current, selector)
    const target = step(items, activeElementIn(container.current), direction)
    if (target === undefined) return
    event.preventDefault()
    target.focus()
    target.click()
  }
  return { container, onKeyDown }
}
