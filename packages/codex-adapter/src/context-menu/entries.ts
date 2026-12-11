import type { ResolvedMenuEntry } from "@chatgpt-mod/sdk"

import type { NativeEntry } from "../profiles.ts"

/** Prefix of the ids of plugin entries in native menus. */
export const ENTRY_PREFIX = "chatgpt-mod:"

/** Title of the section holding plugin entries. */
export const SECTION_TITLE = "Mods"

type Icon = (name: string | null) => string | null

const native = (entry: ResolvedMenuEntry, id: string, icon: Icon): NativeEntry => {
  const image = icon(entry.icon)
  return {
    id,
    label: entry.label,
    enabled: entry.enabled,
    ...(image === null ? {} : { icon: image }),
    ...(entry.submenu === null
      ? {}
      : {
          submenu: entry.submenu.map((sub, index) =>
            sub === "separator"
              ? { id: `${id}.${index}`, label: "", enabled: false, separator: true }
              : native(sub, `${id}.${index}`, icon),
          ),
        }),
  }
}

/** The "Mods" section of a native menu: a title then the entries, ids "chatgpt-mod:<menu>:<path>". */
export const nativeSection = (
  entries: ReadonlyArray<ResolvedMenuEntry>,
  menu: number,
  icon: Icon,
): ReadonlyArray<NativeEntry> => [
  { id: `${ENTRY_PREFIX}${menu}:title`, label: SECTION_TITLE, enabled: false },
  ...entries.map((entry, index) => native(entry, `${ENTRY_PREFIX}${menu}:${index}`, icon)),
]

/** The entry an id designates in the menu shown last, or null. */
export const entryOf = (
  shown: { readonly menu: number; readonly entries: ReadonlyArray<ResolvedMenuEntry> } | null,
  id: string,
): ResolvedMenuEntry | null => {
  if (shown === null || !id.startsWith(`${ENTRY_PREFIX}${shown.menu}:`)) return null
  const path = id.slice(`${ENTRY_PREFIX}${shown.menu}:`.length).split(".").map(Number)
  const [first, second] = path
  const entry = first === undefined ? null : (shown.entries[first] ?? null)
  if (second === undefined) return entry
  const sub = entry?.submenu?.[second]
  return sub === undefined || sub === "separator" ? null : sub
}
