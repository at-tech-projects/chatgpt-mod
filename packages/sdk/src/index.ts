/**
 * Public, stable API for plugin authors. Plugins import only this package and @chatgpt-mod/ui:
 * nothing here exposes how the Codex app is built (docs/adr/0006-regle-d-or.md).
 */
export { definePlugin, type Plugin, PluginContext, provide } from "@chatgpt-mod/runtime"
export {
  type AgentSettingsPatch,
  AgentSettings,
  AgentSettingsError,
  type AgentSettingsValue,
  type AgentState,
  type ModelInfo,
  useAgentSettings,
} from "./agent.ts"
export { type Anchor, Anchors, type MessageActionProps } from "./anchors.ts"
export { type ApprovalEngineOptions, makeApprovalEngine } from "./approval-engine.ts"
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
} from "./approvals.ts"
export {
  AppServer,
  AppServerError,
  type AppServerMethod,
  type AppServerParams,
  type AppServerResults,
  AppServerSchemas,
  callAppServer,
} from "./app-server.ts"
export {
  Composer,
  type Prompt,
  type PromptTransform,
  type Support,
  transformPrompt,
  useComposer,
  usePromptTransform,
} from "./composer.ts"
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
} from "./context-menu.ts"
export {
  type ActiveChatChange,
  type ChatInfo,
  type ChatItem,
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
} from "./conversation.ts"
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
} from "./events.ts"
export { type Notice, Notifications, notify, useNotify } from "./notifications.ts"
export {
  definePanel,
  type Panel,
  type PanelPlacement,
  Panels,
  type RegisteredPanel,
  registerPanel,
  usePanel,
} from "./panels.ts"
export { type Loadable, type Readable, useReadable, type Writable, writable } from "./readable.ts"
export { useService } from "./react-services.tsx"
export { SettingsForm, settingsSection } from "./settings-form.tsx"
export {
  defineSetting,
  readSetting,
  type Setting,
  Settings,
  type SettingUi,
  useSetting,
} from "./settings.ts"
export {
  addShortcut,
  type RegisteredShortcut,
  Shortcuts,
  useWindowShortcut,
  type WindowShortcut,
} from "./shortcuts.ts"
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
export { type AnchorProps, mount, type MountResult, type Owner, Slots } from "./slots.tsx"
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
} from "./tabs.ts"
export { type Chat, type Project, useChats, useProjects, Workspace } from "./workspace.ts"
export {
  AppWindow,
  controlWindow,
  useWindowControls,
  useWindowState,
  type WindowAction,
  type WindowBounds,
  type WindowState,
} from "./window.ts"
