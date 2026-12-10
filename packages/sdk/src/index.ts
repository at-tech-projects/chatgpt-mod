/**
 * Public, stable API for plugin authors. Plugins import only this package and @chatgpt-mod/ui:
 * nothing here exposes how the Codex app is built (docs/adr/0006-regle-d-or.md).
 */
export { definePlugin, type Plugin, PluginContext, provide } from "@chatgpt-mod/runtime"
export { type Anchor, Anchors } from "./anchors.ts"
export { useService } from "./react-services.tsx"
export { type Setting, defineSetting, Settings, useSetting } from "./settings.ts"
export {
  Sidebar,
  type SidebarChat,
  type SidebarEntry,
  type SidebarFilter,
  type SidebarProject,
  type SidebarTree,
  useSidebarFilter,
  visibility,
} from "./sidebar.ts"
export { mount, type MountResult, Slots } from "./slots.tsx"
