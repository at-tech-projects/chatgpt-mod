import { useCallback, useId, useRef, useState } from "react"

/** useId usable in CSS identifiers and ids (React ids contain characters such as ":" or "«"). */
export const useSafeId = (prefix: string) => `${prefix}-${useId().replaceAll(/[^\w-]/gu, "")}`

interface Controllable<T> {
  readonly value?: T | undefined
  readonly defaultValue: T
  readonly onChange?: ((value: T) => void) | undefined
}

/** Adapts a value callback to optional state (no call while nothing is selected). */
export const definedOnly =
  <V>(callback: ((value: V) => void) | undefined) =>
  (value: V | undefined) => {
    if (value !== undefined) callback?.(value)
  }

/** State that a parent may control (`value` + `onChange`) or leave to the component. */
export const useControllable = <T>({ value, defaultValue, onChange }: Controllable<T>) => {
  const [inner, setInner] = useState(defaultValue)
  const controlled = value !== undefined
  const current = controlled ? value : inner
  const latest = useRef(onChange)
  latest.current = onChange
  const set = useCallback(
    (next: T) => {
      if (!controlled) setInner(next)
      latest.current?.(next)
    },
    [controlled],
  )
  return [current, set] as const
}
