/**
 * Grammar of the surface targets that tests resolve without writing selectors on the Codex DOM
 * (docs/adr/0006). The Codex adapter and the SDK's test core read the same grammar:
 *
 * - "anchor:<anchor id>" (for example "anchor:new-chat.setup"),
 * - "panel:<plugin id>/<panel id>",
 * - "tab:<plugin id>/<tab id>",
 * - "section:<plugin id>" (the plugin's page of the Mods settings).
 */
export const SURFACE_KINDS = ["anchor", "panel", "tab", "section"] as const

export type SurfaceKind = (typeof SURFACE_KINDS)[number]

export type SurfaceTarget = `${SurfaceKind}:${string}`

export interface ParsedSurfaceTarget {
  readonly kind: SurfaceKind
  readonly id: string
}

const isKind = (value: string): value is SurfaceKind => SURFACE_KINDS.some((kind) => kind === value)

/** Panel and tab ids are "<plugin id>/<id>"; anchor and section ids have no slash. */
const validId = (kind: SurfaceKind, id: string) => {
  const parts = id.split("/")
  const owned = kind === "panel" || kind === "tab"
  return parts.length === (owned ? 2 : 1) && parts.every((part) => part.length > 0)
}

/** Kind and id of a target, or undefined when it does not follow the grammar. */
export const parseSurfaceTarget = (value: string): ParsedSurfaceTarget | undefined => {
  const separator = value.indexOf(":")
  if (separator < 0) return undefined
  const kind = value.slice(0, separator)
  const id = value.slice(separator + 1)
  return isKind(kind) && validId(kind, id) ? { kind, id } : undefined
}

/** Builds a target, for example surfaceTarget("panel", "notes/editor"). */
export const surfaceTarget = (kind: SurfaceKind, id: string): SurfaceTarget => `${kind}:${id}`
