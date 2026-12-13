import { type ReactNode, useSyncExternalStore } from "react"

import { Button, IconButton } from "../controls/button.tsx"
import { Icon } from "../display/icon.tsx"
import type { IconName } from "../display/icons.ts"
import { withVars } from "../internal/cx.ts"
import { usePopover } from "../internal/popover.ts"
import { UiStyles } from "../styles/index.tsx"

export type ToastTone = "neutral" | "success" | "danger" | "warning" | "info"

export interface ToastOptions {
  readonly title: ReactNode
  readonly description?: ReactNode | undefined
  readonly tone?: ToastTone | undefined
  /** Milliseconds before it disappears (paused on hover); 0 keeps it until dismissed. */
  readonly duration?: number | undefined
  readonly action?: { readonly label: string; readonly onClick: () => void } | undefined
}

interface ToastItem extends ToastOptions {
  readonly id: number
}

let items: ReadonlyArray<ToastItem> = []
let nextId = 1
const listeners = new Set<() => void>()

const publish = (next: ReadonlyArray<ToastItem>) => {
  items = next
  for (const listener of listeners) listener()
}

/** Shows transient notifications in the Toaster of the page. */
export const toast = {
  show: (options: ToastOptions) => {
    const id = nextId
    nextId += 1
    publish([...items, { ...options, id }])
    return id
  },
  dismiss: (id: number) => {
    publish(items.filter((item) => item.id !== id))
  },
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const TONE_ICONS: Readonly<Record<ToastTone, IconName>> = {
  neutral: "info",
  success: "success",
  danger: "error",
  warning: "warning",
  info: "info",
}

const ToastCard = ({ item }: { readonly item: ToastItem }) => {
  const tone = item.tone ?? "neutral"
  const duration = item.duration ?? 5000
  return (
    <div
      role="status"
      className="cgm-toast cgm-intent"
      data-color={tone === "neutral" ? undefined : tone}
    >
      <Icon name={TONE_ICONS[tone]} size={16} />
      <div className="cgm-toast__text">
        <div className="cgm-toast__title">{item.title}</div>
        {item.description === undefined ? null : (
          <div className="cgm-toast__description">{item.description}</div>
        )}
      </div>
      {item.action === undefined ? null : (
        <Button size="sm" onClick={item.action.onClick}>
          {item.action.label}
        </Button>
      )}
      <IconButton
        icon="close"
        label="Dismiss"
        size="2xs"
        tooltip={false}
        onClick={() => {
          toast.dismiss(item.id)
        }}
      />
      {duration > 0 ? (
        <span
          className="cgm-toast__life"
          style={withVars({ "--_toast-duration": `${duration}ms` })}
          onAnimationEnd={() => {
            toast.dismiss(item.id)
          }}
        />
      ) : null}
    </div>
  )
}

/** Where toasts appear (bottom right, top layer). Mount it once, e.g. on the overlay anchor. */
export const Toaster = () => {
  const list = useSyncExternalStore(subscribe, () => items)
  const pop = usePopover({ open: list.length > 0, mode: "manual" })
  return (
    <section
      {...pop.popoverProps}
      ref={(element) => {
        pop.popoverRef.current = element
      }}
      role="region"
      aria-label="Notifications"
      className="cgm-toaster"
    >
      <UiStyles />
      {list.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </section>
  )
}
