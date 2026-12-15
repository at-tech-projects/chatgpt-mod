import type { SurfaceKind } from "@chatgpt-mod/shared"

/**
 * Attributes the core sets on the elements it creates for plugins. Their value is the id of the
 * surface in the grammar of @chatgpt-mod/shared: the anchor id on anchor hosts, "<plugin>/<panel>"
 * on panels and tab contents, the plugin id on the framed sections of the Mods settings page.
 * The slots, panels and tabs write them and locateSurfaces reads them back.
 */
export const SURFACE_ATTRIBUTES = {
  anchor: "data-chatgpt-mod-anchor",
  panel: "data-chatgpt-mod-panel",
  tab: "data-chatgpt-mod-tab",
  section: "data-chatgpt-mod-section",
} as const satisfies Readonly<Record<SurfaceKind, string>>
