import { parseSurfaceTarget } from "@chatgpt-mod/shared"

import { SURFACE_ATTRIBUTES } from "./attributes.ts"

/**
 * Elements the core mounted for plugins that match a surface target ("anchor:new-chat.setup",
 * "panel:<plugin>/<panel>", "tab:<plugin>/<tab>", "section:<plugin>"), in document order. Hidden
 * elements are included (inactive tabs). An invalid target, or one with nothing mounted, gives
 * no element. Native elements of Codex are never returned.
 */
export const locateSurfaces = (doc: Document, target: string): ReadonlyArray<HTMLElement> => {
  const parsed = parseSurfaceTarget(target)
  if (parsed === undefined) return []
  const attribute = SURFACE_ATTRIBUTES[parsed.kind]
  // Compare values instead of building a selector: ids are never escaped into CSS.
  return [...doc.querySelectorAll<HTMLElement>(`[${attribute}]`)].filter(
    (element) => element.getAttribute(attribute) === parsed.id,
  )
}
