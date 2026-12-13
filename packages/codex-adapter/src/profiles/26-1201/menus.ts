import type { MenuTarget } from "@chatgpt-mod/sdk"

import type { MenuProfile, NativeEntry } from "../../profiles.ts"

/**
 * Context menus of Codex 26.1201 (observed live on 2026-12-11, docs/adr/0020):
 * - sidebar chat and project rows: Radix ContextMenu rendered by the page (single-key shortcuts
 *   disable the native menu);
 * - links: native menu built by the page, electronBridge.showContextMenu(items, position) →
 *   invoke "codex_desktop:show-context-menu" → { id } of the chosen item;
 * - messages, the composer, selected text: no page menu, the main process shows its
 *   electron-context-menu (Cut/Copy/Paste…) or nothing.
 */

const COMPOSER = '[contenteditable="true"][data-codex-composer]'

/** Thread ids are "<host>:<id>" in the sidebar. */
const threadId = (value: string) => value.slice(value.indexOf(":") + 1)

/** Text of an element without its action bars. */
const shownText = (element: Element) => {
  const copy = element.cloneNode(true)
  if (!(copy instanceof Element)) return ""
  for (const excluded of copy.querySelectorAll('[data-markdown-copy="exclude"]')) excluded.remove()
  return copy.textContent.trim()
}

const activeChat = (doc: Document) => {
  const row = doc.querySelector<HTMLElement>('[data-app-action-sidebar-thread-active="true"]')
  const id = row?.dataset["appActionSidebarThreadId"]
  return id === undefined ? null : threadId(id)
}

const message = (element: Element, doc: Document): MenuTarget | null => {
  const assistant = element.closest<HTMLElement>("[data-response-update-item]")
  if (assistant !== null) {
    return {
      kind: "message",
      role: "assistant",
      messageId: assistant.dataset["responseUpdateItem"] ?? "",
      chatId: assistant.dataset["responseUpdateThread"] ?? activeChat(doc),
      turnId: assistant.dataset["responseUpdateTurn"] ?? null,
      text: shownText(assistant),
    }
  }
  const user = element.closest<HTMLElement>("[data-local-conversation-user-anchor]")
  if (user === null) return null
  return {
    kind: "message",
    role: "user",
    messageId: user.dataset["historyMessageId"] ?? "",
    chatId: activeChat(doc),
    turnId: null,
    text: shownText(user),
  }
}

const sidebar = (element: Element): MenuTarget | null => {
  const chat = element.closest<HTMLElement>("[data-app-action-sidebar-thread-row]")
  const chatId = chat?.dataset["appActionSidebarThreadId"]
  if (chat !== null && chatId !== undefined) {
    const title = chat.dataset["appActionSidebarThreadTitle"] ?? null
    return { kind: "chat", chatId: threadId(chatId), title }
  }
  const project = element.closest<HTMLElement>("[data-app-action-sidebar-project-row]")
  const projectId = project?.dataset["appActionSidebarProjectId"]
  if (project === null || projectId === undefined) return null
  return {
    kind: "project",
    projectId,
    name: project.dataset["appActionSidebarProjectLabel"] ?? null,
  }
}

const composer = (element: Element, selection: string): MenuTarget | null => {
  const editor = element.closest(COMPOSER)
  if (editor === null) return null
  const draft =
    editor.children.length === 0
      ? editor.textContent
      : [...editor.children].map((block) => block.textContent).join("\n")
  return { kind: "composer", draft, selection }
}

const link = (element: Element): MenuTarget | null => {
  const anchor = element.closest<HTMLAnchorElement>("a[href]")
  return anchor === null ? null : { kind: "link", url: anchor.href, text: shownText(anchor) }
}

/** Innermost first: a link in a message gives the link, then the message. */
const targets = (element: Element, doc: Document): ReadonlyArray<MenuTarget> => {
  const selected = doc.getSelection()?.toString().trim() ?? ""
  const editable = element.closest('[contenteditable="true"], input, textarea') !== null
  const selection: MenuTarget | null =
    selected === "" ? null : { kind: "selection", text: selected, editable }
  return [
    link(element),
    selection,
    message(element, doc),
    composer(element, selected),
    sidebar(element),
  ].filter((target) => target !== null)
}

/** "More" buttons of sidebar rows open the same menu as a right click on the row. */
const menuButton = (element: Element) => {
  const button = element.closest('button[aria-haspopup="menu"]')
  if (button === null) return null
  const row = sidebar(button)
  return row === null ? null : [row]
}

const classOf = (element: Element | null | undefined) => element?.getAttribute("class") ?? ""

/** Classes of the page's own menu parts, read from the open menu. */
const reactClasses = (content: Element) => {
  const item = content.querySelector(':scope > [role="menuitem"]:not([aria-haspopup])')
  const slot = item?.querySelector("[data-leading-icon-slot]")
  return {
    item: classOf(item),
    row: classOf(item?.firstElementChild),
    iconSlot: classOf(slot),
    icon: classOf(slot?.firstElementChild),
    label: classOf(item?.querySelector(".truncate")),
    separator: classOf(content.querySelector(':scope > [role="separator"]')),
  }
}

/** Root menus only: submenus and the application menu bar are labelled by a menu item. */
const isRoot = (content: Element, doc: Document) => {
  const labelledBy = content.getAttribute("aria-labelledby")
  if (labelledBy === null) return true
  const label = doc.querySelector(`[id="${labelledBy.replaceAll('"', '\\"')}"]`)
  return label?.getAttribute("role") !== "menuitem"
}

/** Items of the page's native menus: { id, label, icon, enabled, type, submenu }. */
const toPageItem = (entry: NativeEntry): unknown =>
  entry.separator === true
    ? { id: entry.id, type: "separator", label: "" }
    : {
        id: entry.id,
        label: entry.label,
        enabled: entry.enabled,
        ...(entry.icon === undefined ? {} : { icon: entry.icon }),
        ...(entry.submenu === undefined ? {} : { submenu: entry.submenu.map(toPageItem) }),
      }

export const MENUS_26_1201: MenuProfile = {
  targets,
  menuButton,
  react: { content: '[data-radix-menu-content][role="menu"]', isRoot, classes: reactClasses },
  page: {
    channel: "codex_desktop:show-context-menu",
    available: (view) => {
      const bridge: unknown = Reflect.get(view, "electronBridge")
      return (
        typeof bridge === "object" &&
        bridge !== null &&
        typeof Reflect.get(bridge, "showContextMenu") === "function"
      )
    },
    toItems: (entries) => entries.map(toPageItem),
    chosen: (reply) => {
      const id: unknown =
        typeof reply === "object" && reply !== null ? Reflect.get(reply, "id") : null
      return typeof id === "string" ? id : null
    },
    nothing: { id: null },
  },
  paths: {
    chat: ["react"],
    project: ["react"],
    link: ["page"],
    message: ["main"],
    composer: ["main"],
    selection: ["main"],
  },
  probe: "[data-app-action-sidebar-thread-row]",
}
