import type { FidelityProfile } from "../../fidelity/types.ts"
import type { ConformanceProfile, ReactProfile } from "../../profiles.ts"

const THREAD_ID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu
const localChat = (id: string) => (THREAD_ID.test(id) ? `/local/${id}` : null)

/** Codex 26.1201: the app's React, components, icons and routes (inspected on 2026-12-11). */
export const REACT_26_1201: ReactProfile = {
  runtimeExport: "__webpack_require__",
  contextElement: "button[data-color]",
  components: {
    button: {
      selector: "button[data-color][data-variant][data-size]",
      props: ["color", "variant", "size"],
    },
    tooltip: {
      selector: "button[data-app-shell-sidebar-trigger]",
      props: ["content", "forceOpen"],
    },
  },
  routes: {
    home: "/",
    settings: "/settings/general-settings",
    localChat,
    // A chat started here can keep a client key in the URL after its server id is known.
    isSource: (path, chatId, scope) =>
      (scope === chatId && path === localChat(chatId)) ||
      (/^client-new-thread[:-]/u.test(scope) &&
        THREAD_ID.test(scope.slice("client-new-thread:".length)) &&
        path === `/local/${scope}`),
  },
  icons: {
    module: "bVeK",
    names: {
      plus: "plus-lg-light-20",
      minus: "minus-lg-light-20",
      close: "xmark-md-light-20",
      check: "checkmark-md-light-20",
      "chevron-down": "chevron-down-md-light-20",
      "chevron-left": "chevron-left-lg-light-20",
      "chevron-right": "chevron-right-lg-light-20",
      "arrow-up": "arrow-up-lg-light-20",
      "arrow-down": "arrow-down-lg-light-20",
      "arrow-left": "arrow-left-lg-light-20",
      "arrow-right": "arrow-right-lg-light-20",
      external: "open-link-light-20",
      search: "magnifying-glass-lg-light-20",
      more: "ellipsis-horizontal-light-20",
      settings: "gear-light-20",
      pencil: "pencil-light-20",
      trash: "trash-light-20",
      copy: "square-on-square-light-20",
      link: "link-light-20",
      info: "info-circle-light-20",
      warning: "exclamation-mark-triangle-light-16",
      error: "circle-exclamationmark-light-20",
      success: "circle-checkmark-light-20",
      folder: "folder-light-20",
      file: "document-light-20",
      chat: "chat-bubble-light-20",
      compose: "square-and-pencil-light-20",
      sidebar: "sidebar-light-20",
      filter: "filter-light-20",
      star: "star-fill-light-16",
      pin: "pin-light-20",
      eye: "eye-light-20",
      "eye-off": "eye-slash-light-20",
      refresh: "arrows-clockwise-rotate-lg-light-20",
      download: "arrow-down-line-horizontal-light-20",
      upload: "arrow-up-line-horizontal-light-20",
      code: "code-light-20",
      terminal: "terminal-light-20",
      sparkles: "sparkles-light-20",
      home: "home-light-20",
      bell: "bell-light-20",
      user: "person-light-20",
      lock: "lock-light-20",
      clock: "clock-light-20",
      play: "play-light-20",
      stop: "stop-light-20",
      grip: "drag-light-20",
      globe: "globe-light-20",
      palette: "paint-palette-light-20",
      archive: "archive-light-20",
      bolt: "bolt-light-20",
    },
  },
}

export const CONFORMANCE_26_1201: ConformanceProfile = {
  home: [
    "app.overlay",
    "window.title-bar",
    "window.caption-bar",
    "sidebar.projects-header",
    "composer.toolbar",
  ],
  optional: ["sidebar.project-row"],
  settings: ["settings.section"],
  contextual: {
    "composer.above": "needs a thread composer (not opened by the probe)",
    "message.actions": "needs an open chat (not opened by the probe)",
    "new-chat.setup": "26.1209 only: the new-chat screen of this build is not mapped",
  },
  request: "model/list",
}

export const FIDELITY_26_1201: FidelityProfile = {
  menuTrigger: 'button[command="toggle-popover"][commandfor][aria-haspopup="menu"]',
  references: [
    {
      id: "sidebar.project-row",
      scene: "home",
      codex: "[data-app-action-sidebar-project-row]",
      sample: "list-row",
      parts: [{ name: "row", codex: "", kit: ".cgm-row", properties: "nav-row" }],
    },
    {
      id: "menu",
      scene: "menu",
      codex: "[data-native-menu-surface]:popover-open",
      sample: "menu",
      parts: [
        { name: "surface", codex: "", kit: ".cgm-surface", properties: "surface" },
        { name: "item", codex: '[role="menuitem"]', kit: ".cgm-menu-item", properties: "row" },
      ],
    },
    {
      id: "tooltip",
      scene: "tooltip",
      codex: '[role="tooltip"][data-state$="open"]',
      sample: "tooltip",
      parts: [{ name: "surface", codex: "", kit: ".cgm-tooltip", properties: "surface" }],
    },
    {
      id: "settings.row",
      scene: "settings",
      codex: '[data-settings-search-entry]:has([id$="-label"]):has([role=switch]:not([disabled]))',
      sample: "settings-row",
      parts: [
        { name: "row", codex: "", kit: ".cgm-settings-row", properties: "settings-row" },
        {
          name: "label",
          codex: '[id$="-label"]',
          kit: ".cgm-settings-row__label",
          properties: "text",
        },
        {
          name: "description",
          codex: '[id$="-description"]',
          kit: ".cgm-settings-row__description",
          properties: "text",
        },
      ],
    },
    {
      id: "switch",
      scene: "settings",
      codex: "[data-settings-panel] [role=switch]:not([disabled])",
      sample: "switch",
      parts: [
        { name: "track", codex: ":scope > span", kit: ".cgm-switch__track", properties: "track" },
      ],
    },
    {
      id: "select",
      scene: "settings",
      codex: "[data-settings-search-entry] button[aria-haspopup]:not(:has(img))",
      sample: "select",
      parts: [{ name: "trigger", codex: "", kit: ".cgm-select", properties: "select" }],
    },
    {
      id: "search",
      scene: "settings",
      codex: "div:has(> #settings-search)",
      sample: "search",
      parts: [{ name: "field", codex: "", kit: ".cgm-search", properties: "field" }],
    },
  ],
}
