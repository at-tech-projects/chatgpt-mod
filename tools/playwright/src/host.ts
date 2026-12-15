import { HOST_GLOBAL } from "@chatgpt-mod/protocol"
import type { Page } from "@playwright/test"
import { Schema } from "effect"

const host = "globalThis[" + JSON.stringify(HOST_GLOBAL) + "]"

/** Source text evaluated in the page: true once no plugin is pending. */
export const SETTLED = `(() => { const status = ${host}?.status() ?? []; return status.length > 0 && status.every((p) => p.state !== "pending") })()`

const HostState = Schema.Literals(["none", "without locate", "ready"])
/**
 * What the page offers the harness: no host (the loader did not start), a host without locate
 * (a loader built before it) or a host that resolves surface targets.
 */
export type HostState = typeof HostState.Type

/**
 * The HostState of the window, run in the page from the source text of this function: its body
 * uses nothing from this module. Same reading of the host as the surface engine.
 */
export const hostStateIn = (hostName: string): HostState => {
  const found: unknown = Reflect.get(globalThis, hostName)
  if (typeof found !== "object" || found === null) return "none"
  return typeof Reflect.get(found, "locate") === "function" ? "ready" : "without locate"
}

/** The HostState of the page, checked on its way back. */
export const hostState = async (page: Page) =>
  Schema.decodeSync(HostState)(await page.evaluate(hostStateIn, HOST_GLOBAL))

/** Result of __chatgptMod.diagnostics(), as plain data. */
export const hostDiagnostics = (page: Page): Promise<unknown> =>
  page.evaluate("JSON.parse(JSON.stringify(" + host + ".diagnostics()))")

/** Disables what makes two captures of the same state differ. */
const FREEZE_STYLE =
  "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}"

/**
 * Adds the frozen style to the current document, unless it is already there. A navigation or a
 * reload drops it, so each call checks the document. True when the style was added.
 */
const FREEZE = `(() => {
  if (document.querySelector("style[data-chatgpt-mod-freeze]")) return false
  const style = document.createElement("style")
  style.dataset.chatgptModFreeze = ""
  style.textContent = ${JSON.stringify(FREEZE_STYLE)}
  ;(document.head ?? document.documentElement).append(style)
  return true
})()`

// Two frames so that the frozen styles are painted.
const TWO_FRAMES =
  "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))"

/** Freezes the document shown in the page, until its next navigation or reload. */
export const freezePage = async (page: Page) => {
  if ((await page.evaluate(FREEZE)) === true) await page.evaluate(TWO_FRAMES)
}

/**
 * Source text evaluated in the page at the start of each test. The trace viewer cannot load the
 * copy's stylesheets, served from app://, so its DOM snapshots would be unstyled. Each linked
 * sheet gets a copy of its rules in a <style> placed right after it, which snapshots keep. The
 * rules are identical and at the same place in the cascade, so the window renders the same.
 * Relative url() values are made absolute first. data: values and fragment-only values such as
 * url(#id), which point into the document, stay as they are.
 *
 * Each copy follows its link: it is removed with the link, refreshed when the link loads another
 * sheet or changes media, and removed while the link is disabled or no longer a stylesheet.
 * Rules inserted by script into a loaded sheet are copied again at the next load of the window or
 * at the start of the next test. The copies and their observer live in one document: a navigation
 * or a reload drops them, and keepStyledSnapshots applies the script again to the new document.
 */
export const STYLED_SNAPSHOTS = `(() => {
  const copies = (globalThis.__chatgptModTraceCopies ??= new Map())
  const watched = (globalThis.__chatgptModTraceLinks ??= new WeakSet())
  const rulesOf = (link) => {
    const sheet = link.sheet
    if (!sheet || sheet.disabled) return undefined
    let text = ""
    try {
      for (const rule of sheet.cssRules) text += rule.cssText + "\\n"
    } catch {
      return undefined
    }
    return text.replace(/url\\(\\s*(["']?)([^"')]+)\\1\\s*\\)/g, (match, quote, value) =>
      value.startsWith("data:") || value.startsWith("#")
        ? match
        : 'url("' + new URL(value, sheet.href).href + '")')
  }
  const sync = (link) => {
    const active = link.isConnected && link.rel === "stylesheet" && !link.disabled
    const text = active ? rulesOf(link) : undefined
    const copy = copies.get(link)
    if (text === undefined) {
      copy?.remove()
      copies.delete(link)
      return
    }
    const style = copy ?? document.createElement("style")
    style.dataset.chatgptModTraceCopy = link.href
    style.media = link.media
    if (style.textContent !== text) style.textContent = text
    if (link.nextElementSibling !== style) link.after(style)
    copies.set(link, style)
  }
  const watch = (link) => {
    if (!watched.has(link)) {
      watched.add(link)
      // A new or re-pointed link has its rules once its sheet is loaded.
      link.addEventListener("load", () => sync(link))
    }
    sync(link)
  }
  const sweep = () => {
    for (const link of copies.keys()) if (!link.isConnected) sync(link)
  }
  const linksIn = (node) =>
    node instanceof HTMLLinkElement
      ? [node]
      : node instanceof Element
        ? [...node.querySelectorAll("link")]
        : []
  for (const link of document.querySelectorAll("link")) watch(link)
  sweep()
  if (globalThis.__chatgptModStyledSnapshots) return
  globalThis.__chatgptModStyledSnapshots = true
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes" && record.target instanceof HTMLLinkElement)
        sync(record.target)
      for (const node of record.addedNodes) for (const link of linksIn(node)) watch(link)
    }
    sweep()
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href", "rel", "media", "disabled"],
  })
})()`

const styledPages = new WeakSet<Page>()

/**
 * Applies STYLED_SNAPSHOTS to the document shown in the page, then to each document it loads
 * after a navigation or a reload. The page is followed once, however many times this is called.
 */
export const keepStyledSnapshots = async (page: Page) => {
  if (!styledPages.has(page)) {
    styledPages.add(page)
    // A page closed or navigated again before the script ran has nothing left to style: the next
    // load applies it to the document that replaced it.
    page.on("load", () => void Promise.allSettled([page.evaluate(STYLED_SNAPSHOTS)]))
  }
  await page.evaluate(STYLED_SNAPSHOTS)
}
