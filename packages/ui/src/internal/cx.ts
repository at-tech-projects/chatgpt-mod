import type { CSSProperties } from "react"

/** Joins class names, skipping empty values. */
export const cx = (...classes: ReadonlyArray<string | false | null | undefined>) =>
  classes.filter((value) => typeof value === "string" && value !== "").join(" ")

/** `data-*` flag: present (empty string) when true, absent otherwise. */
export const flag = (on: boolean | undefined) => (on === true ? "" : undefined)

/** Keys of a record, typed (Object.keys returns string[]). */
export const keysOf = <K extends string>(record: Readonly<Record<K, unknown>>) =>
  Object.keys(record).filter((key): key is K => Object.hasOwn(record, key))

/** Inline style setting CSS custom properties (`--_x`), merged with regular properties. */
export const withVars = (
  vars: Readonly<Record<`--${string}`, string | undefined>>,
  style: CSSProperties = {},
): CSSProperties => {
  const defined: Record<string, string> = {}
  for (const [name, value] of Object.entries(vars)) {
    if (value !== undefined) defined[name] = value
  }
  return Object.assign<CSSProperties, Record<string, string>>({ ...style }, defined)
}
