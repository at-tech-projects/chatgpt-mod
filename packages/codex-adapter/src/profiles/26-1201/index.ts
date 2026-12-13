import type { AnchorTarget, BuildProfile, SidebarProjectInfo } from "../../profiles.ts"
import { agentComposer, agentSurface, CLIENT_THREAD } from "./composer.ts"
import { MENUS_26_1201 } from "./menus.ts"
import { PROMPT_CALLS_26_1201 } from "./prompt-calls.ts"
import { serverRequests26_1201 } from "./server-requests.ts"
import { TABS_26_1201 } from "./tabs.ts"
import { codex26_1201Theme } from "./theme.ts"
import { CONFORMANCE_26_1201, FIDELITY_26_1201, REACT_26_1201 } from "./ui.ts"

/** Codex 26.1201.x (MSIX 26.1201.5006.0, app 26.1201.41126), inspected on 2026-12-10. */

const SIDEBAR = {
  container: "[data-sidebar-project-container-id]",
  project: '[data-sidebar-project-container-id^="project:"]',
  projectId: "data-sidebar-project-container-id",
  chatRow: "[data-interactive-row-button]",
}

const one = (parent: Element | null | undefined, before: Node | null = null) =>
  parent === null || parent === undefined ? [] : [{ key: "", parent, before, props: {} }]

const projectsHeader = (doc: Document) => {
  const first = [...doc.querySelectorAll(SIDEBAR.project)].find(
    (element) => element.parentElement?.closest(SIDEBAR.container) === null,
  )
  const list = first?.parentElement
  return one(list?.parentElement, list ?? null)
}

/** End of the label of each project row (its action buttons only show on hover). */
const projectRows = (doc: Document): ReadonlyArray<AnchorTarget> =>
  [...doc.querySelectorAll<HTMLElement>("[data-app-action-sidebar-project-row]")].flatMap((row) => {
    const projectId = row.dataset["appActionSidebarProjectId"]
    const label = row.firstElementChild?.lastElementChild
    return projectId === undefined || label === null || label === undefined
      ? []
      : [{ key: projectId, parent: label, before: label.lastElementChild, props: { projectId } }]
  })

/** The action bar under each user and assistant message. */
const messageActions = (doc: Document): ReadonlyArray<AnchorTarget> => {
  const assistant = [...doc.querySelectorAll<HTMLElement>("[data-response-update-item]")].flatMap(
    (message) => {
      const bar = message.querySelector(
        '[data-markdown-copy="exclude"] [data-markdown-copy="exclude"]',
      )
      const messageId = message.dataset["responseUpdateItem"] ?? ""
      return bar === null || messageId === ""
        ? []
        : [
            {
              key: messageId,
              parent: bar,
              before: null,
              props: {
                messageId,
                chatId: message.dataset["responseUpdateThread"] ?? null,
                turnId: message.dataset["responseUpdateTurn"] ?? null,
                role: "assistant",
              },
            },
          ]
    },
  )
  const user = [
    ...doc.querySelectorAll<HTMLElement>("[data-local-conversation-user-anchor]"),
  ].flatMap((message) => {
    const bar = message.querySelector('[data-markdown-copy="exclude"]')
    const messageId = message.dataset["historyMessageId"] ?? ""
    return bar === null || messageId === ""
      ? []
      : [
          {
            key: messageId,
            parent: bar,
            before: null,
            props: { messageId, chatId: null, turnId: null, role: "user" },
          },
        ]
  })
  return [...assistant, ...user]
}

const titleBar = (doc: Document) => {
  const end = doc.querySelector('[data-app-shell-titlebar] [data-app-shell-header-slot="end"]')
  const controls = end?.lastElementChild?.firstElementChild
  return one(controls, controls?.firstChild ?? null)
}

/** Top strip of the window (drag region holding the application menu bar); the system window
 * buttons are drawn over its reserved trailing padding. */
const captionBar = (doc: Document) => {
  const menubar = doc
    .querySelector("#application-menu-trigger-file-menu")
    ?.closest('[role="menubar"]')
  return one(menubar?.parentElement)
}

/** Content column of the "Mods" settings page created by mods-settings/mount.ts. */
const settingsSection = (doc: Document) =>
  one(doc.querySelector("[data-chatgpt-mod-settings-content]"))

/** Thread ids are "<host>:<id>" in the sidebar. */
const threadId = (value: string) => value.slice(value.indexOf(":") + 1)

/** Thread of the messages on screen; other chats stay mounted but hidden. */
const visibleThread = (doc: Document) => {
  const shown = [...doc.querySelectorAll<HTMLElement>("[data-response-update-thread]")].filter(
    (message) => message.getClientRects().length > 0,
  )
  return shown.at(-1)?.dataset["responseUpdateThread"] ?? null
}

/** The sidebar can be rendered twice (docked and peek): entries are merged by project id. */
const sidebarProjects = (doc: Document): ReadonlyArray<SidebarProjectInfo> => {
  const byId = new Map<string, SidebarProjectInfo>()
  for (const entry of sidebarEntries(doc)) {
    const known = byId.get(entry.id)
    byId.set(
      entry.id,
      known === undefined
        ? entry
        : { ...known, chatIds: [...new Set([...known.chatIds, ...entry.chatIds])] },
    )
  }
  return [...byId.values()]
}

const sidebarEntries = (doc: Document): ReadonlyArray<SidebarProjectInfo> =>
  [...doc.querySelectorAll(SIDEBAR.project)]
    .filter((element) => element.parentElement?.closest(SIDEBAR.container) === null)
    .flatMap((container) => {
      const row = container.querySelector<HTMLElement>("[data-app-action-sidebar-project-row]")
      const id = row?.dataset["appActionSidebarProjectId"]
      if (row === null || id === undefined) return []
      const chatIds = [
        ...container.querySelectorAll<HTMLElement>("[data-app-action-sidebar-thread-id]"),
      ].map((chat) => threadId(chat.dataset["appActionSidebarThreadId"] ?? ""))
      return [{ id, name: row.dataset["appActionSidebarProjectLabel"] ?? "", chatIds }]
    })

// Compact composers reserve the leading column for the attachment button alone.
const composerToolbar = (doc: Document) => {
  const controls = doc.querySelectorAll('[data-composer-leading-controls="true"]')
  const [target] = controls
  if (controls.length !== 1 || !target || target.closest("[hidden],[inert]")) return []
  const layout = target.closest<HTMLElement>("[data-composer-layout]")
  return layout?.dataset["composerLayout"] === "multiline" ? one(target) : []
}

const INLINE = "display:inline-flex;align-items:center;gap:4px"

export const codex26_1201: BuildProfile = {
  name: "26.1201",
  source: "packages/codex-adapter/src/profiles/26-1201/index.ts",
  matches: (appVersion) => appVersion.startsWith("26.1201."),
  theme: codex26_1201Theme,
  sidebar: SIDEBAR,
  anchors: {
    "app.overlay": (doc) => one(doc.body),
    "sidebar.projects-header": projectsHeader,
    "sidebar.project-row": projectRows,
    "message.actions": messageActions,
    "window.title-bar": titleBar,
    "window.caption-bar": captionBar,
    "composer.above": (doc) => {
      const layout = agentComposer(doc)
      return one(layout?.parentElement, layout)
    },
    "composer.toolbar": composerToolbar,
    "settings.section": settingsSection,
  },
  hostStyles: {
    "app.overlay":
      "position:fixed;top:0;left:0;width:0;height:0;overflow:visible;z-index:2147483647",
    "sidebar.project-row": INLINE,
    "message.actions": INLINE,
    "window.title-bar": `${INLINE};pointer-events:auto;-webkit-app-region:no-drag`,
    "window.caption-bar": `${INLINE};margin-inline-start:auto;pointer-events:auto;-webkit-app-region:no-drag`,
    "composer.toolbar": INLINE,
    "settings.section": "display:flex;flex-direction:column;gap:24px",
  },
  watchedAttributes: [
    "data-app-action-sidebar-thread-active",
    "data-app-action-sidebar-thread-id",
    "data-response-update-thread",
    "data-response-update-host",
    "data-turn-key",
    "data-composer-layout",
    "data-composer-leading-controls",
    "inert",
    "hidden",
    "data-composer-body",
    "data-codex-composer",
    "data-placeholder-is-label",
    "contenteditable",
    "data-settings-panel-slug",
    "data-app-shell-workspace-layout",
  ],
  sidebarProjects,
  sessionSurfaces: { agent: agentSurface },
  sessions: { scopedWorktrees: () => false },
  composer: { editor: '[contenteditable="true"][data-codex-composer]' },
  activeChat: (doc) => {
    const row = doc.querySelector<HTMLElement>('[data-app-action-sidebar-thread-active="true"]')
    const id = row?.dataset["appActionSidebarThreadId"]
    if (id !== undefined) {
      const thread = threadId(id)
      return thread.startsWith(CLIENT_THREAD) ? visibleThread(doc) : thread
    }
    if (doc.querySelector("[data-codex-composer][data-placeholder-is-label]") !== null) return null
    const shown = doc.querySelector<HTMLElement>("[data-response-update-thread]")
    return visibleThread(doc) ?? shown?.dataset["responseUpdateThread"] ?? null
  },
  chatListed: (doc, chatId) =>
    [...doc.querySelectorAll<HTMLElement>("[data-app-action-sidebar-thread-id]")].some(
      (row) => threadId(row.dataset["appActionSidebarThreadId"] ?? "") === chatId,
    ),
  traffic: {
    hostId: "local",
    outgoingChannel: "codex_desktop:message-from-view",
    outgoingEvent: "codex-message-from-view",
    sender: (view) => {
      const bridge: unknown = Reflect.get(view, "electronBridge")
      const send: unknown =
        typeof bridge === "object" && bridge !== null
          ? Reflect.get(bridge, "sendMessageFromView")
          : undefined
      return typeof send === "function"
        ? (message) => Promise.resolve(Reflect.apply(send, bridge, [message]))
        : null
    },
    response: (reply) => ({
      type: "mcp-response",
      hostId: "local",
      threadId: reply.threadId,
      response: { id: reply.id, result: reply.result },
    }),
  },
  rpc: {
    prompts: PROMPT_CALLS_26_1201,
    request: "sendRequest",
    serverRequests: serverRequests26_1201,
  },
  settingsPage: {
    nav: "nav [data-settings-nav-scroll-container]",
    navItem: "[data-settings-panel-slug]",
    selectedClasses: ["text-emphasis", "bg-secondary-ghost-hover"],
    panel: "[data-settings-panel]",
    titleClass: "text-default heading-xl",
    columnClass: "mx-auto w-full px-panel max-w-3xl",
  },
  react: REACT_26_1201,
  tabs: TABS_26_1201,
  conformance: CONFORMANCE_26_1201,
  fidelity: FIDELITY_26_1201,
  menus: MENUS_26_1201,
}
