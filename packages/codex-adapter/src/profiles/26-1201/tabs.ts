import type { TabsProfile } from "../../profiles.ts"

/**
 * Codex 26.1201: the app's tabs and main navigation (inspected on 2026-12-11, docs/research/tabs).
 * The tab panel controller and the tab type registry are found by shape in the bundler's module
 * cache; the module ids are hints only.
 */
export const TABS_26_1201: TabsProfile = {
  controller: { module: "ZU27", panel: "right" },
  paneWidth: "stored",
  registry: { module: "EpL9", probeKind: "unrestored-route" },
  scopeElement: "[data-app-shell-main-surface]",
  scopeKey: "clientThreadId",
  // The home draft gets a new clientThreadId on every load: home is identified by its path.
  identityKeys: ["routeConversationId", "pathname"],
  layout: {
    selector: "[data-app-shell-workspace-layout]",
    attribute: "data-app-shell-workspace-layout",
    full: "full",
  },
  layoutToggle: '[data-app-shell-workspace-layout-toggle="right-panel"]',
  tabTitle: {
    selector: "[data-app-shell-tab-controller][data-tab-id]",
    idAttribute: "data-tab-id",
  },
  navigation: {
    // The sidebar also has builtin destinations (orbit chats): only the rail list of "home",
    // where "home" sits in its own wrapper.
    anchor: 'nav [data-sidebar-destination="builtin:home"]',
    destination: "[data-sidebar-destination]",
    button: { color: "secondary", variant: "ghost", size: "xl", iconSize: "lg", pill: false },
  },
}
