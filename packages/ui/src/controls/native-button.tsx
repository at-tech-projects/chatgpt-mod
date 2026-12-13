import { type ReactNode, useLayoutEffect, useRef } from "react"

import type { NativeButtonHost, NativeButtonIsland, NativeButtonProps } from "../internal/host.ts"

/** Text of children made only of strings and numbers, or undefined. */
export const plainText = (children: ReactNode): string | undefined => {
  if (typeof children === "string" || typeof children === "number") return String(children)
  if (!Array.isArray(children)) return undefined
  const parts: Array<unknown> = children
  return parts.every((part) => typeof part === "string" || typeof part === "number")
    ? parts.join("")
    : undefined
}

/**
 * A button rendered by the host into a `display: contents` container: the host's button is laid
 * out as if it were this component's own element.
 */
export const NativeButton = ({
  host,
  props,
}: {
  readonly host: NativeButtonHost
  readonly props: NativeButtonProps
}) => {
  const container = useRef<HTMLSpanElement>(null)
  const island = useRef<NativeButtonIsland | null>(null)
  useLayoutEffect(() => {
    const element = container.current
    if (element === null) return
    const mounted = host.mount(element)
    island.current = mounted
    return () => {
      island.current = null
      mounted.unmount()
    }
  }, [host])
  useLayoutEffect(() => {
    island.current?.render(props)
  })
  return <span ref={container} style={{ display: "contents" }} data-cgm-native="button" />
}
