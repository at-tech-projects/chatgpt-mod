/** Elements of `container` matching `selector` that can take focus (not disabled). */
export const focusables = (container: HTMLElement | null, selector: string) =>
  container === null
    ? []
    : [...container.querySelectorAll<HTMLElement>(selector)].filter(
        (element) =>
          element.getAttribute("aria-disabled") !== "true" && !element.hasAttribute("disabled"),
      )

type Direction = "next" | "previous" | "first" | "last"

const KEY_DIRECTIONS: Readonly<Record<string, Direction>> = {
  ArrowDown: "next",
  ArrowRight: "next",
  ArrowUp: "previous",
  ArrowLeft: "previous",
  Home: "first",
  End: "last",
}

/** Direction for a navigation key, limited to one axis ("vertical" ignores left/right). */
export const directionOf = (key: string, axis: "vertical" | "horizontal") => {
  if (axis === "vertical" && (key === "ArrowLeft" || key === "ArrowRight")) return
  if (axis === "horizontal" && (key === "ArrowUp" || key === "ArrowDown")) return
  return KEY_DIRECTIONS[key]
}

/** Next item in a wrapping list, from the currently focused one. */
export const step = <T>(items: ReadonlyArray<T>, current: T | undefined, direction: Direction) => {
  if (items.length === 0) return
  if (direction === "first") return items[0]
  if (direction === "last") return items.at(-1)
  const index = current === undefined ? -1 : items.indexOf(current)
  if (index === -1) return direction === "next" ? items[0] : items.at(-1)
  const offset = direction === "next" ? 1 : -1
  return items[(index + offset + items.length) % items.length]
}

/** First item after the current one whose text starts with `char` (menu typeahead). */
export const typeahead = (
  items: ReadonlyArray<HTMLElement>,
  current: HTMLElement | undefined,
  char: string,
) => {
  const start = current === undefined ? 0 : items.indexOf(current) + 1
  const ordered = [...items.slice(start), ...items.slice(0, start)]
  const wanted = char.toLowerCase()
  return ordered.find((item) => item.textContent.trim().toLowerCase().startsWith(wanted))
}

export const activeElementIn = (container: HTMLElement | null) => {
  const active = container?.ownerDocument.activeElement
  return active instanceof HTMLElement && container?.contains(active) === true ? active : undefined
}

/** Menu rows follow the pointer with focus, so hover and keyboard share one highlight. */
export const focusOnPointer = (event: { readonly currentTarget: HTMLElement }) => {
  const element = event.currentTarget
  if (
    element.ownerDocument.activeElement !== element &&
    element.getAttribute("aria-disabled") !== "true"
  ) {
    element.focus()
  }
}
