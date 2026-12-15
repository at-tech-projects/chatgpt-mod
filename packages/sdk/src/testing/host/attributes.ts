import type { SurfaceKind } from "@chatgpt-mod/shared"

/**
 * Attributes of the elements the doubles render, by surface kind. Their value is the id of the
 * surface: the anchor id on anchor hosts, "<plugin>/<panel>" on panels and tab contents, the
 * plugin id on settings sections. elementSlots, elementPanels and fakeTabs write them,
 * surfaceAccess reads them back.
 */
export const SURFACE_ATTRIBUTES = {
  anchor: "data-anchor",
  panel: "data-panel",
  tab: "data-tab",
  section: "data-section",
} as const satisfies Readonly<Record<SurfaceKind, string>>
