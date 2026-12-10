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
/** Overrides the user configuration file (default: %APPDATA%/chatgpt-mod/config.json). */
export const CONFIG_ENV = "CHATGPT_MOD_CONFIG"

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
  /** invoke(SettingsWrite) → void: persists one plugin setting in config.json. */
  settingsWrite: "chatgpt-mod:settings-write",
  /** event(SettingsChanged): a setting changed (sent to every app window). */
  settingsChanged: "chatgpt-mod:settings-changed",
  /** invoke(WindowOpen) → void: opens a new app window showing a plugin panel. */
  windowOpen: "chatgpt-mod:window-open",
} as const

/** Query parameter carrying the panel a chatgpt-mod window shows ("<plugin>/<panel>"). */
export const PANEL_QUERY = "chatgptModPanel"
