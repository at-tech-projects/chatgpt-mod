import { Effect } from "effect"
import { createElement } from "react"
import { createRoot } from "react-dom/client"

import { addStyle, type DomWatcher } from "./dom.ts"
import { makeModsDirectory, type ModsDirectory } from "./mods-directory.ts"
import { modsPageStyle } from "./mods-page-style.ts"
import { ModsPage } from "./mods-page.tsx"
import type { BuildProfile, SettingsPageProfile } from "./profiles.ts"
import { CORE_ID } from "./settings.ts"

/** Hides the native content of the Settings panel while the "Mods" page is shown. */
export const REPLACED_ATTRIBUTE = "data-chatgpt-mod-replaced"

const element = <K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attributes: Readonly<Record<string, string>> = {},
) => {
  const created = doc.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) created.setAttribute(name, value)
  return created
}

const buildNav = (doc: Document) => {
  const group = element(doc, "div", {
    "data-chatgpt-mod-settings-nav": "",
    style: "display:flex;flex-direction:column;gap:4px",
  })
  const label = element(doc, "div", {
    style: "padding:4px 12px;color:var(--color-text-tertiary);font-weight:500",
  })
  label.textContent = "chatgpt-mod"
  const button = element(doc, "button", { type: "button", "aria-label": "Mods" })
  button.textContent = "Mods"
  group.append(label, button)
  return { group, button }
}

/** Header (React), settings content (anchor host) and list of mods (React portal). */
const buildPage = (doc: Document, profile: BuildProfile) => {
  const page = element(doc, "div", {
    "data-chatgpt-mod-settings-page": "",
    "data-view": "index",
    style: "flex:1;min-height:0;overflow-y:auto;padding:32px 0",
  })
  const column = element(doc, "div", {
    class: profile.settingsPage.columnClass,
    style: "display:flex;flex-direction:column",
  })
  const header = element(doc, "div", { "data-chatgpt-mod-settings-header": "" })
  const content = element(doc, "div", { "data-chatgpt-mod-settings-content": "" })
  const list = element(doc, "div", { "data-chatgpt-mod-settings-list": "" })
  column.append(header, content, list)
  page.append(column)
  return { page, column, header, content, list }
}

type Nav = ReturnType<typeof buildNav>
type Page = ReturnType<typeof buildPage>

/** Puts the Mods page in the Settings panel; native entries lose their selection meanwhile. */
const makeReplacement = (doc: Document, settings: SettingsPageProfile, page: Page) => {
  const stripped = new Map<Element, string | null>()
  const restore = () => {
    for (const child of doc.querySelectorAll(`[${REPLACED_ATTRIBUTE}]`)) {
      child.removeAttribute(REPLACED_ATTRIBUTE)
    }
    for (const [item, current] of stripped) {
      item.classList.add(...settings.selectedClasses)
      if (current !== null) item.setAttribute("aria-current", current)
    }
    stripped.clear()
    page.page.remove()
  }
  const showPage = (panel: Element) => {
    if (page.page.parentElement !== panel) panel.append(page.page)
    for (const child of panel.children) {
      if (child !== page.page) child.setAttribute(REPLACED_ATTRIBUTE, "")
    }
    for (const item of doc.querySelectorAll(`${settings.navItem}[aria-current]`)) {
      stripped.set(item, item.getAttribute("aria-current"))
      item.removeAttribute("aria-current")
      item.classList.remove(...settings.selectedClasses)
    }
  }
  return { restore, showPage }
}

/** Shows or hides the Mods page and its navigation entry. */
const makeView = (doc: Document, profile: BuildProfile, nav: Nav, page: Page) => {
  const settings = profile.settingsPage
  const { restore, showPage } = makeReplacement(doc, settings, page)
  /** Brings the page in line with `open`; false when the Settings page is not on screen. */
  const sync = (open: boolean) => {
    const list = doc.querySelector(settings.nav)
    const panel = doc.querySelector(settings.panel)
    if (list === null || panel === null) {
      nav.group.remove()
      restore()
      return false
    }
    if (nav.group.parentElement !== list) list.append(nav.group)
    const native = doc.querySelector(`${settings.navItem}:not([aria-current])`)
    if (native !== null) nav.button.className = native.className
    nav.button.classList.toggle(settings.selectedClasses[0] ?? "", open)
    if (open) {
      nav.button.setAttribute("aria-current", "page")
      showPage(panel)
    } else {
      nav.button.removeAttribute("aria-current")
      restore()
    }
    return true
  }
  const remove = () => {
    restore()
    nav.group.remove()
  }
  return { sync, remove }
}

/**
 * Renders the page's own React tree until the scope closes. Each visit gets a fresh tree, so the
 * search and the scroll position of a previous visit do not linger.
 */
const mountPage = (profile: BuildProfile, page: Page, mods: ModsDirectory) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const root = createRoot(page.header)
      let visit = 0
      const render = () => {
        root.render(
          createElement(ModsPage, {
            key: String(visit),
            mods,
            titleClass: profile.settingsPage.titleClass,
            scroller: page.page,
            column: page.column,
            list: page.list,
          }),
        )
      }
      render()
      const revisit = () => {
        visit += 1
        mods.open(null)
        render()
      }
      return { root, revisit }
    }),
    ({ root }) =>
      Effect.sync(() => {
        root.unmount()
      }),
  )

/**
 * Adds a "Mods" entry to the navigation of the official Settings page. Selecting it replaces the
 * Settings content by the list of mods (docs/adr/0031); a mod's page hosts its
 * Anchors.Settings.Section components. Selecting any native entry gives the content back.
 * Returns the directory of mods, which tells the slots what to render.
 */
export const makeSettingsPage = (doc: Document, profile: BuildProfile, watcher: DomWatcher) =>
  Effect.gen(function* () {
    const mods = makeModsDirectory(CORE_ID)
    yield* addStyle(doc, modsPageStyle(mods.coreId))
    const nav = buildNav(doc)
    const page = buildPage(doc, profile)
    const view = makeView(doc, profile, nav, page)
    const { revisit } = yield* mountPage(profile, page, mods)
    let open = false
    const sync = () => {
      open = view.sync(open) && open
    }
    const onNavClick = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest(profile.settingsPage.navItem) === null || target === null) return
      open = false
      mods.open(null)
      sync()
    }
    nav.button.addEventListener("click", () => {
      revisit()
      open = true
      sync()
    })
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        doc.addEventListener("click", onNavClick, true)
      }),
      () =>
        Effect.sync(() => {
          doc.removeEventListener("click", onNavClick, true)
          view.remove()
        }),
    )
    yield* watcher.subscribe(sync)
    sync()
    return mods
  })
