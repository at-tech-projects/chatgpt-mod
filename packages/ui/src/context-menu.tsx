import { type KeyboardEvent, type MouseEvent, type ReactNode, useRef, useState } from "react"

import { FloatingList, useListNavigation } from "./internal/floating.tsx"
import { usePopover } from "./internal/popover.ts"
import { MenuContext } from "./menu.tsx"
import { UiStyles } from "./styles/index.tsx"

export interface ContextMenuProps {
  /** The menu items (MenuItem, MenuSeparator…). */
  readonly menu: ReactNode
  readonly children: ReactNode
  readonly label?: string | undefined
}

const isMenuKey = (event: KeyboardEvent) =>
  event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")

/** Opens a menu at the pointer on right click, or with Shift+F10 / the context menu key. */
/** Opening at a point; focus returns to the element focused before opening. */
const useOpenAtPoint = (pop: ReturnType<typeof usePopover>) => {
  const [point, setPoint] = useState({ x: 0, y: 0 })
  const openAt = (x: number, y: number, from: Element) => {
    const active = from.ownerDocument.activeElement
    pop.triggerRef.current = active instanceof HTMLElement ? active : null
    setPoint({ x, y })
    pop.setOpen(true)
  }
  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault()
    openAt(event.clientX, event.clientY, event.currentTarget)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!isMenuKey(event)) return
    event.preventDefault()
    const rect = (
      event.target instanceof Element ? event.target : event.currentTarget
    ).getBoundingClientRect()
    openAt(rect.left, rect.bottom, event.currentTarget)
  }
  return { point, onContextMenu, onKeyDown }
}

export const ContextMenu = ({ menu, children, label }: ContextMenuProps) => {
  const pop = usePopover({})
  const list = useRef<HTMLElement>(null)
  const { point, onContextMenu, onKeyDown } = useOpenAtPoint(pop)
  const nav = useListNavigation({
    list,
    open: pop.open,
    items: "[role^=menuitem]",
    onTab: () => {
      pop.close()
    },
  })
  return (
    <MenuContext
      value={{
        close: () => {
          pop.close(true)
        },
      }}
    >
      <UiStyles />
      <div className="cgm-context-target" onContextMenu={onContextMenu} onKeyDown={onKeyDown}>
        {children}
      </div>
      <FloatingList
        pop={pop}
        list={list}
        role="menu"
        label={label}
        placement="point"
        style={{ left: point.x, top: point.y }}
        onKeyDown={nav.onKeyDown}
      >
        {menu}
      </FloatingList>
    </MenuContext>
  )
}
