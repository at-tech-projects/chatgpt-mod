import { type ComponentProps, createContext, type ReactNode, useRef } from "react"

import { UiStyles } from "../styles/index.tsx"
import { FloatingList, useListNavigation } from "./floating.tsx"
import { type PopoverOptions, usePopover } from "./popover.ts"

/** Lets items close the menu they belong to and restore focus. */
export const MenuContext = createContext<{ readonly close: () => void } | null>(null)

export const useMenu = (items: string, options: PopoverOptions = {}) => {
  const pop = usePopover(options)
  const list = useRef<HTMLElement>(null)
  const nav = useListNavigation({
    list,
    open: pop.open,
    items,
    onTab: () => {
      pop.close()
    },
  })
  return { pop, list, ...nav }
}

interface MenuRootProps extends Pick<
  ComponentProps<typeof FloatingList>,
  "children" | "label" | "placement" | "style"
> {
  readonly menu: ReturnType<typeof useMenu>
  readonly trigger: ReactNode
}

export const MenuRoot = ({ menu, trigger, children, label, placement, style }: MenuRootProps) => (
  <MenuContext
    value={{
      close: () => {
        menu.pop.close(true)
      },
    }}
  >
    <UiStyles />
    {trigger}
    <FloatingList
      pop={menu.pop}
      list={menu.list}
      role="menu"
      label={label}
      placement={placement}
      style={style}
      onKeyDown={menu.onKeyDown}
    >
      {children}
    </FloatingList>
  </MenuContext>
)
