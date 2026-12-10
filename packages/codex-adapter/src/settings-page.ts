import { Effect } from "effect"

import type { DomWatcher } from "./dom.ts"
import type { BuildProfile, SettingsPageProfile } from "./profiles.ts"

/** Hides the native content of the Settings panel while the "Mods" page is shown. */
export const REPLACED_ATTRIBUTE = "data-chatgpt-mod-replaced"
const EMPTY_TEXT = "Aucun plugin n’ajoute de réglages pour l’instant."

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

const buildPage = (doc: Document, profile: BuildProfile) => {
  const page = element(doc, "div", {
    "data-chatgpt-mod-settings-page": "",
    style: "flex:1;min-height:0;overflow-y:auto;padding:32px 0",
  })
  const column = element(doc, "div", {
    class: profile.settingsPage.columnClass,
    style: "display:flex;flex-direction:column;gap:24px",
  })
  const title = element(doc, "h1", { class: profile.settingsPage.titleClass })
  title.textContent = "Mods"
  const intro = element(doc, "p", { style: "color:var(--color-text-secondary);margin:0" })
  intro.textContent = "Réglages des plugins chatgpt-mod, enregistrés dans config.json."
  const content = element(doc, "div", { "data-chatgpt-mod-settings-content": "" })
  const empty = element(doc, "p", {
    "data-chatgpt-mod-settings-empty": "",
    style: "color:var(--color-text-tertiary)",
  })
  empty.textContent = EMPTY_TEXT
  column.append(title, intro, content, empty)
  page.append(column)
  return { page, content, empty }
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
    page.empty.hidden = page.content.childElementCount > 0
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
 * Adds a "Mods" entry to the navigation of the official Settings page. Selecting it replaces the
 * Settings content by a page whose content column hosts the Anchors.Settings.Section anchor;
 * selecting any native entry gives the content back.
 */
export const makeSettingsPage = (doc: Document, profile: BuildProfile, watcher: DomWatcher) =>
  Effect.gen(function* () {
    const nav = buildNav(doc)
    const view = makeView(doc, profile, nav, buildPage(doc, profile))
    let open = false
    const sync = () => {
      open = view.sync(open) && open
    }
    const onNavClick = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest(profile.settingsPage.navItem) === null || target === null) return
      open = false
      sync()
    }
    nav.button.addEventListener("click", () => {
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
  })
