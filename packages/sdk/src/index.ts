/**
 * Public, stable API for plugin authors. Plugins import only this package and @chatgpt-mod/ui:
 * nothing here exposes how the Codex app is built (docs/adr/0006-regle-d-or.md).
 */
export { definePlugin, type Plugin, PluginContext, provide } from "@chatgpt-mod/runtime"
export * from "./agents/index.ts"
export * from "./sessions/index.ts"
export {
  type Anchor,
  Anchors,
  type MessageActionProps,
  type NewChatSetupProps,
} from "./surfaces/anchors.ts"
export { type ApprovalEngineOptions, makeApprovalEngine } from "./approvals/engine.ts"
export {
  Approval,
  type ApprovalDecision,
  type ApprovalHandler,
  type ApprovalInfo,
  type ApprovalOutcome,
  type ApprovalRecord,
  type ApprovalRequest,
  Approvals,
  type ApprovalVote,
  onApproval,
  useApprovalLog,
} from "./approvals/approvals.ts"
export {
  AppServer,
  AppServerError,
  type AppServerMethod,
  type AppServerParams,
  type AppServerResults,
  AppServerSchemas,
  callAppServer,
} from "./chat/app-server.ts"
export * from "./composer/index.ts"
export {
  ContextMenu,
  contextMenu,
  type ContextMenuItem,
  type ContextSubmenuItem,
  type MenuContext,
  type MenuContribution,
  type MenuTarget,
  type MenuTargetKind,
  type MenuTargetOf,
  type ResolvedMenuEntry,
  resolveContextMenu,
  useContextMenuItem,
} from "./surfaces/context-menu.ts"
export {
  type ActiveChatChange,
  type ChatInfo,
  type ChatItem,
  ChatNavigation,
  Conversation,
  type ConversationSnapshot,
  ConversationState,
  type DiffInfo,
  type ItemEvent,
  type PromptInfo,
  type TurnInfo,
  type TurnStatus,
  useActiveChat,
  useConversation,
} from "./chat/conversation.ts"
export {
  type ChatScoped,
  defineChatEvent,
  defineEvent,
  emit,
  type EventFilter,
  Events,
  type EventType,
  type FilterFor,
  makeEventBus,
  on,
  type TurnOrigin,
  useEvent,
} from "./reactivity/events.ts"
export { type Notice, Notifications, notify, useNotify } from "./surfaces/notifications.ts"
export {
  definePanel,
  type Panel,
  type PanelPlacement,
  Panels,
  type RegisteredPanel,
  registerPanel,
  usePanel,
} from "./surfaces/panels.ts"
export {
  type Loadable,
  type Readable,
  useReadable,
  type Writable,
  writable,
} from "./reactivity/readable.ts"
export { useService } from "./react/react-services.tsx"
export * from "./persistence/storage.ts"
export * from "./persistence/trackers.ts"
export * from "./workflow/index.ts"
export { SettingsForm, settingsSection } from "./settings/form.tsx"
export {
  defineSetting,
  readSetting,
  type Setting,
  Settings,
  type SettingUi,
  useSetting,
} from "./settings/settings.ts"
export {
  addShortcut,
  type RegisteredShortcut,
  Shortcuts,
  useWindowShortcut,
  type WindowShortcut,
} from "./surfaces/shortcuts.ts"
export {
  Sidebar,
  type SidebarChat,
  type SidebarEntry,
  type SidebarFilter,
  type SidebarProject,
  type SidebarTree,
  useSidebarFilter,
  visibility,
} from "./surfaces/sidebar.ts"
export { type AnchorProps, mount, type MountResult, type Owner, Slots } from "./surfaces/slots.tsx"
export {
  defineTab,
  openTab,
  type RegisteredDestination,
  registerTab,
  type Tab,
  type TabInfo,
  type TabOpenOptions,
  Tabs,
  type TabsView,
  useTab,
  useTabs,
  useTabState,
} from "./surfaces/tabs.ts"
export { type Chat, type Project, useChats, useProjects, Workspace } from "./chat/workspace.ts"
export {
  AppWindow,
  controlWindow,
  useWindowControls,
  useWindowState,
  type WindowAction,
  type WindowBounds,
  type WindowState,
} from "./surfaces/window.ts"
export * from "./worktrees/index.ts"
