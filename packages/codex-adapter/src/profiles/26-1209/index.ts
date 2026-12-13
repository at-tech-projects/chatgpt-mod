import type { BuildProfile } from "../../profiles.ts"
import { localGuards } from "../../sessions/guard-config.ts"
import { codex26_1201 } from "../26-1201/index.ts"
import { newChat26_1209, newChatSetup } from "./new-chat.ts"
import { codex26_1209Theme } from "./theme.ts"

// Electron reports "MacIntel" on Apple Silicon too. Each guard was verified on this build's CLI.
const localGuard: BuildProfile["sessions"]["localGuard"] = (view) => {
  const platform = view?.navigator.platform
  if (platform === "Win32") return localGuards.windows
  if (platform === "MacIntel") return localGuards.macos
  return null
}

const VERSION = "26.1209.22210"
const SWITCH_STATE = ':is([aria-checked="true"], [aria-checked="false"])'
const ACTIVE = '[data-app-action-sidebar-thread-active="true"]'
const TIMELINE = '[data-app-action-timeline-scroll][data-mcp-app-scroll-host="true"][role="region"]'
const TRANSCRIPT = "[data-rail-chat-transcript]"
const EDITOR = '[data-codex-composer="true"][contenteditable="true"][role="textbox"]'
const TOOLBAR = '[data-composer-leading-controls="true"]'
const CLIENT_KEY = /^client-new-thread[:-]/u

const only = (root: ParentNode, selector: string) => {
  const nodes = root.querySelectorAll<HTMLElement>(selector)
  return nodes.length === 1 ? (nodes[0] ?? null) : null
}

const visible = (node: HTMLElement) =>
  node.closest("[hidden]") === null && node.checkVisibility({ visibilityProperty: true })

/** A temporary row key never identifies a session. The archive action names the server thread. */
const activeArchive = (doc: Document) => {
  const row = only(doc, ACTIVE)
  if (row === null || !visible(row)) return null
  const { appActionSidebarThreadId: key, sidebarArchiveThreadId: archive } = row.dataset
  if (
    row.dataset["appActionSidebarThreadHostId"] !== "local" ||
    row.dataset["appActionSidebarThreadKind"] !== "local" ||
    key?.startsWith("local:") !== true ||
    archive === undefined ||
    archive.trim() === "" ||
    CLIENT_KEY.test(archive)
  )
    return null
  const id = key.slice("local:".length)
  return id === archive || /^client-new-thread[:-].+/u.test(id) ? archive : null
}

const matchesResponse = (message: HTMLElement, transcript: HTMLElement, chatId: string) => {
  const turn = message.dataset["responseUpdateTurn"]
  const final = message.closest("[data-local-conversation-final-assistant]")
  const virtual = final?.closest("[data-turn-key]")?.closest("[data-virtualized-turn]")
  return (
    virtual?.closest(TRANSCRIPT) === transcript &&
    message.dataset["responseUpdateHost"] === "local" &&
    message.dataset["responseUpdateThread"] === chatId &&
    message.dataset["responseAnnotationConversation"] === chatId &&
    turn !== undefined &&
    turn.trim() !== ""
  )
}

const confirmedTimeline = (doc: Document, chatId: string) => {
  const timeline = only(doc, TIMELINE)
  if (timeline === null || !visible(timeline)) return null
  const transcript = only(timeline, TRANSCRIPT)
  if (transcript === null) return null
  const messages = timeline.querySelectorAll<HTMLElement>(
    "[data-response-update-thread], [data-response-annotation-conversation]",
  )
  if (
    messages.length === 0 ||
    ![...messages].every((node) => matchesResponse(node, transcript, chatId))
  ) {
    return null
  }
  return timeline
}

/** Keep the legacy resolver for stable keys and the older client-new-thread: form. */
const activeChat = (doc: Document) => {
  const current = codex26_1201.activeChat(doc)
  if (current?.startsWith("client-new-thread-") !== true) return current
  const archive = activeArchive(doc)
  return archive !== null && confirmedTimeline(doc, archive) !== null ? archive : null
}

const threadComposer = (timeline: HTMLElement) => {
  const footer = only(timeline, '[data-thread-scroll-footer="true"]')
  if (footer === null || footer.closest(TRANSCRIPT) || footer.querySelector(TRANSCRIPT)) return null
  return only(footer, '[data-thread-find-composer="true"]')
}

const composerAbove = (doc: Document) => {
  const timelines = [...doc.querySelectorAll<HTMLElement>(TIMELINE)].filter(visible)
  const timeline = timelines[0]
  if (timelines.length !== 1 || timeline === undefined) return []
  const composer = threadComposer(timeline)
  const parent = composer?.parentElement
  if (!composer || !parent || composer.closest("[inert]") || !visible(composer)) return []
  const root = only(composer, '[data-codex-composer-root][data-composer-placement="thread"]')
  if (root === null || only(root, EDITOR) === null) return []
  return [{ key: "", parent, before: composer, props: {} }]
}

const composerDropTarget = (timeline: HTMLElement) => {
  const composer = threadComposer(timeline)
  if (composer === null) return null
  const root = only(composer, '[data-codex-composer-root][data-composer-placement="thread"]')
  return root === null ? null : only(root, "[data-codex-composer-reference-drop-target]")
}

const agentComposer = (timeline: HTMLElement) => {
  const drop = composerDropTarget(timeline)
  if (drop === null) return null
  // The input has its own layout. Only the body parent covers both the input and the toolbar.
  const body = only(drop, '[data-composer-layout="multiline"] > [data-composer-body]')
  if (body === null || body.parentElement === null) return null
  const layout = body.parentElement
  const input = only(body, "[data-composer-layout][data-composer-input]")
  const doc = timeline.ownerDocument
  const editor = only(doc, "[data-codex-composer]")
  const toolbar = only(doc, TOOLBAR)
  if (
    editor?.matches(EDITOR) !== true ||
    input?.contains(editor) !== true ||
    toolbar === null ||
    !layout.contains(toolbar)
  )
    return null
  return layout
}

const agentSurface = (doc: Document, chatId: string) => {
  if (activeArchive(doc) !== chatId) return null
  const timeline = confirmedTimeline(doc, chatId)
  return timeline === null ? null : agentComposer(timeline)
}

export const codex26_1209: BuildProfile = {
  ...codex26_1201,
  name: VERSION,
  source: "packages/codex-adapter/src/profiles/26-1209/index.ts",
  matches: (appVersion) => appVersion === VERSION,
  theme: codex26_1209Theme,
  anchors: {
    ...codex26_1201.anchors,
    "composer.above": composerAbove,
    "new-chat.setup": newChatSetup,
  },
  hostStyles: {
    ...codex26_1201.hostStyles,
    "new-chat.setup": "display:inline-flex;align-items:center;flex:none",
  },
  newChat: newChat26_1209,
  conformance: {
    ...codex26_1201.conformance,
    home: [...codex26_1201.conformance.home, "new-chat.setup"],
    contextual: Object.fromEntries(
      Object.entries(codex26_1201.conformance.contextual).filter(([id]) => id !== "new-chat.setup"),
    ),
  },
  fidelity: {
    ...codex26_1201.fidelity,
    menuTrigger:
      'nav [data-sidebar-nav-list]:has(> button[data-sidebar-destination]) > button[aria-haspopup="menu"]',
    menuInteraction: "keyboard",
    references: codex26_1201.fidelity.references.map((reference) => {
      switch (reference.id) {
        case "switch":
          return { ...reference, matchChecked: true, codex: `${reference.codex}${SWITCH_STATE}` }
        case "menu":
          return {
            ...reference,
            codex: '[role="menu"][data-radix-menu-content][data-state="open"]',
          }
        case "sidebar.project-row":
          return { ...reference, sample: "emphasized-row" }
        default:
          return reference
      }
    }),
  },
  traffic: { ...codex26_1201.traffic, client: { module: "Dgwo", factory: "V" } },
  tabs: {
    ...codex26_1201.tabs,
    paneWidth: {
      separator: '[role="separator"][aria-orientation="vertical"][aria-valuemin="320"]',
      panel:
        '[data-app-shell-tab-panel-controller="right"][data-tab-id]:not([inert],[aria-hidden="true"])',
    },
    navigation: {
      ...codex26_1201.tabs.navigation,
      anchor:
        'nav [data-sidebar-nav-list]:has(> button[aria-haspopup]) > [data-sidebar-destination="builtin:skills"]',
      destination:
        "[data-sidebar-nav-list] > button:is([data-sidebar-destination], [aria-haspopup])",
    },
  },
  activeChat,
  sessionSurfaces: { agent: agentSurface },
  sessions: { localGuard },
  watchedAttributes: [
    ...codex26_1201.watchedAttributes,
    "data-app-action-sidebar-thread-host-id",
    "data-app-action-sidebar-thread-kind",
    "data-sidebar-archive-thread-id",
    "data-app-action-timeline-scroll",
    "data-mcp-app-scroll-host",
    "data-rail-chat-transcript",
    "data-virtualized-turn",
    "data-local-conversation-final-assistant",
    "data-response-annotation-conversation",
    "data-response-update-turn",
    "data-thread-scroll-footer",
    "data-thread-find-composer",
    "data-codex-composer-root",
    "data-composer-placement",
    "data-codex-composer-reference-drop-target",
    "data-composer-input",
    "data-clear-selector-available",
    "role",
  ],
}
