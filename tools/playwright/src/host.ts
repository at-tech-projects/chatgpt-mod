import { HOST_GLOBAL } from "@chatgpt-mod/protocol"
import type { Page } from "@playwright/test"
import { Schema } from "effect"

const host = "globalThis[" + JSON.stringify(HOST_GLOBAL) + "]"

/** Source text evaluated in the page: true once no plugin is pending. */
export const SETTLED = `(() => { const status = ${host}?.status() ?? []; return status.length > 0 && status.every((p) => p.state !== "pending") })()`

const PluginStatus = Schema.Struct({ id: Schema.String, state: Schema.String })

/** Plugin statuses reported by the host of the page. */
export const hostStatus = async (page: Page) =>
  Schema.decodeUnknownSync(Schema.Array(PluginStatus))(
    await page.evaluate("JSON.parse(JSON.stringify(" + host + "?.status() ?? []))"),
  )

/** True when the host resolves surface targets (loader built with locate). */
export const hostLocates = async (page: Page) =>
  Schema.decodeUnknownSync(Schema.Boolean)(
    await page.evaluate("typeof " + host + '?.locate === "function"'),
  )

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
 * Relative url() values are made absolute first. Sheets added later get a copy when they load.
 */
export const STYLED_SNAPSHOTS = `(() => {
  const copy = (link) => {
    const sheet = link.sheet
    if (!sheet || link.nextElementSibling?.dataset?.chatgptModTraceCopy === link.href) return
    let text = ""
    try {
      for (const rule of sheet.cssRules) text += rule.cssText + "\\n"
    } catch {
      return
    }
    text = text.replace(/url\\(\\s*(["']?)([^"')]+)\\1\\s*\\)/g, (match, quote, value) =>
      value.startsWith("data:") ? match : 'url("' + new URL(value, sheet.href).href + '")')
    const style = document.createElement("style")
    style.dataset.chatgptModTraceCopy = link.href
    style.textContent = text
    link.after(style)
  }
  for (const link of document.querySelectorAll('link[rel="stylesheet"]')) copy(link)
  if (globalThis.__chatgptModStyledSnapshots) return
  globalThis.__chatgptModStyledSnapshots = true
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node instanceof HTMLLinkElement && node.rel === "stylesheet") {
          if (node.sheet) copy(node)
          else node.addEventListener("load", () => copy(node), { once: true })
        }
  }).observe(document.documentElement, { childList: true, subtree: true })
})()`
