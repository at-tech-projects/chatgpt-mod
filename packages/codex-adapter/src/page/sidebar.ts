import { type Sidebar, type SidebarFilter, type SidebarTree, visibility } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { type BuildProfile, topLevelProjects } from "../profiles.ts"
import type { DomWatcher } from "./dom.ts"

export const HIDDEN_ATTRIBUTE = "data-chatgpt-mod-hidden"

interface SidebarNode {
  readonly tree: SidebarTree
  readonly project: Element
  readonly rows: ReadonlyArray<Element>
}

/** Name of a project: aria-label, or its first text for cloud projects that have none. */
const projectName = (project: Element) => {
  const label = project.getAttribute("aria-label")
  if (label !== null && label !== "") return label
  const walker = project.ownerDocument.createTreeWalker(project, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent?.trim() ?? ""
    if (text !== "") return text
  }
  return ""
}

/** Largest ancestor of a chat button that contains no other chat row. */
const rowOf = (button: Element, container: Element, chatRow: string) => {
  let row = button
  while (
    row.parentElement !== null &&
    row.parentElement !== container &&
    row.parentElement.querySelectorAll(chatRow).length === 1
  ) {
    row = row.parentElement
  }
  return row
}

/** Reads the sidebar projects and their chats from the DOM of the given build. */
const readSidebar = (doc: Document, profile: BuildProfile): ReadonlyArray<SidebarNode> =>
  topLevelProjects(doc, profile).map((project) => {
    const buttons = [...project.querySelectorAll(profile.sidebar.chatRow)]
    const id = project.getAttribute(profile.sidebar.projectId) ?? ""
    const chats = buttons.map((button, index) => ({
      id: `${id}#${index}`,
      title: button.getAttribute("aria-label") ?? button.textContent.trim(),
    }))
    return {
      tree: { project: { id, name: projectName(project) }, chats },
      project,
      rows: buttons.map((button) => rowOf(button, project, profile.sidebar.chatRow)),
    }
  })

const setHidden = (element: Element, hide: boolean) => {
  if (hide) element.setAttribute(HIDDEN_ATTRIBUTE, "")
  else element.removeAttribute(HIDDEN_ATTRIBUTE)
}

const applyFilters = (
  doc: Document,
  profile: BuildProfile,
  filters: ReadonlyArray<SidebarFilter>,
) => {
  for (const node of readSidebar(doc, profile)) {
    const shown = visibility(node.tree, filters)
    setHidden(node.project, !shown.project)
    for (const [index, row] of node.rows.entries()) {
      setHidden(row, shown.chats[index] !== true)
    }
  }
}

const clearFilters = (doc: Document) => {
  for (const element of doc.querySelectorAll(`[${HIDDEN_ATTRIBUTE}]`)) {
    element.removeAttribute(HIDDEN_ATTRIBUTE)
  }
}

/** Sidebar service for a Codex build; filters are re-applied after every re-render. */
export const makeSidebar = (doc: Document, profile: BuildProfile, watcher: DomWatcher) =>
  Effect.gen(function* () {
    const filters = new Set<SidebarFilter>()
    const refresh = () => {
      if (filters.size === 0) clearFilters(doc)
      else applyFilters(doc, profile, [...filters])
    }
    yield* watcher.subscribe(refresh)
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        clearFilters(doc)
      }),
    )
    const service: Sidebar["Service"] = {
      addFilter: (filter) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            filters.add(filter)
            refresh()
          }),
          () =>
            Effect.sync(() => {
              filters.delete(filter)
              refresh()
            }),
        ),
    }
    return service
  })
