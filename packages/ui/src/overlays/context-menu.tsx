import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react"

import { MenuRoot, useMenu } from "../internal/menu.tsx"
import type { usePopover } from "../internal/popover.ts"

export interface ContextMenuProps {
  /** The menu items (MenuItem, MenuSeparator…). */
  readonly menu: ReactNode
  readonly children: ReactNode
  readonly label?: string | undefined
}

const isMenuKey = (event: KeyboardEvent) =>
  event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")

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

/** Opens a menu at the pointer on right click, or with Shift+F10 / the context menu key. */
export const ContextMenu = ({ menu, children, label }: ContextMenuProps) => {
  const root = useMenu("[role^=menuitem]")
  const { point, onContextMenu, onKeyDown } = useOpenAtPoint(root.pop)
  return (
    <MenuRoot
      menu={root}
      trigger={
        <div className="cgm-context-target" onContextMenu={onContextMenu} onKeyDown={onKeyDown}>
          {children}
        </div>
      }
      label={label}
      placement="point"
      style={{ left: point.x, top: point.y }}
    >
      {menu}
    </MenuRoot>
  )
}
