/**
 * Contract shared by the patcher, the main-process loader, the renderer host and the build tools.
 * Changing a value here is a breaking change for installed copies: bump PROTOCOL_VERSION.
 */
export const PROTOCOL_VERSION = 1

/** Global object installed by the renderer host in every app page. */
export const HOST_GLOBAL = "__chatgptMod"

/**
 * Bare specifiers that plugin bundles read from the renderer host instead of bundling them,
 * so every plugin shares one Effect runtime, one React and one SDK. Plugins never render with
 * react-dom themselves: the core mounts their components on anchors.
 */
export const SHARED_MODULES = [
  "effect",
  "react",
  "react/jsx-runtime",
  "@chatgpt-mod/sdk",
  "@chatgpt-mod/ui",
] as const

export type SharedModule = (typeof SHARED_MODULES)[number]

/** Overrides the loader file required by the bootstrap stub injected into app.asar. */
export const LOADER_ENV = "CHATGPT_MOD_LOADER"
/** Overrides the plugin directory (default: %APPDATA%/chatgpt-mod/plugins). */
export const PLUGINS_ENV = "CHATGPT_MOD_PLUGINS"
/** Opt in to the examples for this launch only. */
export const EXAMPLES_ENV = "CHATGPT_MOD_EXAMPLES"
/** Overrides the user configuration file (default: %APPDATA%/chatgpt-mod/config.json). */
export const CONFIG_ENV = "CHATGPT_MOD_CONFIG"
/**
 * Absolute path of the main-process loader log for this launch (default: loader.log next to the
 * loader file). The patcher names a fresh file per launch so it confirms a start from that
 * launch's own lines only. An older loader ignores it and keeps the default file.
 */
export const LOADER_LOG_ENV = "CHATGPT_MOD_LOADER_LOG"
/** App folder of the official Store install, given by the patcher to the copy it starts. */
export const OFFICIAL_APP_ENV = "CHATGPT_MOD_OFFICIAL_APP"
/**
 * "1" when the patcher gives the copy a Codex home that the official app never reads (macOS
 * development and automation profiles). The loader then has no shared config.toml to guard.
 * Absent on older patchers: the guard keeps running, as before.
 */
export const PRIVATE_CODEX_HOME_ENV = "CHATGPT_MOD_PRIVATE_CODEX_HOME"

export const LOADER_FILE = "loader.cjs"
export const RENDERER_HOST_FILE = "renderer-host.js"
/** Session preload registered by the loader (isolated world of app pages, docs/adr/0010). */
export const PRELOAD_FILE = "preload.cjs"
export const PLUGIN_MANIFEST_FILE = "plugin.json"
export const PLUGIN_RENDERER_FILE = "renderer.js"

/** Global exposed by the session preload in the main world of app:// pages (docs/adr/0010). */
export const BRIDGE_GLOBAL = "__chatgptModBridge"

/** Prefix of every IPC channel owned by chatgpt-mod; the preload refuses any other channel. */
export const BRIDGE_PREFIX = "chatgpt-mod:"

/** Renderer → main requests and main → renderer events of the bridge. */
export const BridgeChannels = {
  /** invoke(StorageRequest) → StorageReply, private versioned data per plugin. */
  storage: "chatgpt-mod:storage",
  /** invoke(TrackerRequest) → TrackerReply, scoped to a plugin, project and source. */
  tracker: "chatgpt-mod:tracker",
  /** invoke(WorktreeRequest) → WorktreeReply, scoped to an explicitly authorized project. */
  worktree: "chatgpt-mod:worktree",
  /** invoke(WorktreeAccessRequest) → WorktreeAccessReply, explicit native confirmation. */
  worktreeAccess: "chatgpt-mod:worktree-access",
  /** invoke(SettingsWrite) → void: persists one plugin setting in config.json. */
  settingsWrite: "chatgpt-mod:settings-write",
  /** event(SettingsChanged): a setting changed (sent to every app window). */
  settingsChanged: "chatgpt-mod:settings-changed",
  /** invoke(WindowOpen) → void: opens a new app window showing a plugin panel. */
  windowOpen: "chatgpt-mod:window-open",
  /** invoke(ContextMenuPrepare) → void: plugin entries of the next menu the main process builds
   * for this page (text selection, links, editable fields: docs/adr/0020). */
  contextMenuPrepare: "chatgpt-mod:context-menu-prepare",
  /** event(ContextMenuSelect): the user chose a plugin entry of a menu built by the main process. */
  contextMenuSelect: "chatgpt-mod:context-menu-select",
  /** invoke(WindowControl) → WindowState | null: applies one declared action (docs/adr/0021). */
  windowControl: "chatgpt-mod:window-control",
  /** invoke(WindowQuery) → WindowState | null: current state of a window (null: not open). */
  windowState: "chatgpt-mod:window-state",
  /** event(WindowStateChanged): a window the page asked about changed state. */
  windowStateChanged: "chatgpt-mod:window-state-changed",
  /** invoke(ShortcutsSet) → void: the window-wide shortcuts of this page (replaces the list). */
  shortcutsSet: "chatgpt-mod:shortcuts-set",
  /** event(ShortcutPressed): one of this page's shortcuts was pressed. */
  shortcutPressed: "chatgpt-mod:shortcut-pressed",
  /** invoke() → NativeInfo: which main-process hooks are installed (conformance). */
  nativeInfo: "chatgpt-mod:native-info",
} as const

/** Query parameter carrying the panel a chatgpt-mod window shows ("<plugin>/<panel>"). */
export const PANEL_QUERY = "chatgptModPanel"
