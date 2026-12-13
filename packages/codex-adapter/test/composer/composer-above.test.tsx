import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import { Anchors, definePlugin, mount, Slots, useReadable, writable } from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act, waitFor } from "@testing-library/react"
import { Schema } from "effect"

import { fixture, startCore } from "../harness.ts"

const shown = writable(false)
const Summary = () => (useReadable(shown) ? <section>Résumé</section> : null)
const plugin = definePlugin({
  id: "summary",
  inject: [Slots],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Composer.Above, Summary),
})
const host = '[data-chatgpt-mod-anchor="composer.above"]'
const element = (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Missing ${selector}`)
  return found
}

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  shown.set(false)
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

for (const [appVersion, file, selector] of [
  ["26.1201.41126", "codex-26.1201.html", "main > [data-composer-layout]"],
  ["26.1209.22210", "codex-26.1209.22210.html", "[data-thread-find-composer]"],
] as const) {
  test(`${appVersion} keeps the attachment column empty of plugins in compact mode`, async () => {
    document.body.innerHTML = await fixture(file)
    const layout = element('[data-composer-layout="multiline"]')
    const editor = element("[data-codex-composer]")
    const controls = element("[data-composer-leading-controls]")
    const original = controls.innerHTML
    const anchor = '[data-chatgpt-mod-anchor="composer.toolbar"]'
    const toolbar = definePlugin({
      id: "composer-example",
      inject: [Slots],
      config: Schema.Struct({}),
      setup: () => mount(Anchors.Composer.Toolbar, () => <button type="button">Action</button>),
    })
    editor.textContent = "Brouillon"
    editor.tabIndex = 0
    editor.focus()
    layout.dataset["composerLayout"] = "single-line"
    const core = await startCore([toolbar], { appVersion })
    try {
      expect(document.querySelector(anchor)).toBeNull()
      layout.dataset["composerLayout"] = "multiline"
      await waitFor(() => {
        expect(controls.querySelector(anchor)?.textContent).toBe("Action")
      })
      layout.setAttribute("inert", "")
      await waitFor(() => {
        // Avoid formatting the entire Happy DOM tree on each waitFor retry.
        expect(document.querySelector(anchor) === null).toBe(true)
      })
      layout.removeAttribute("inert")
      await waitFor(() => {
        expect(controls.querySelector(anchor)?.textContent).toBe("Action")
      })
      layout.dataset["composerLayout"] = "single-line"
      await waitFor(() => {
        expect(controls.innerHTML).toBe(original)
      })
      expect(document.activeElement === editor).toBe(true)
      expect(editor.textContent).toBe("Brouillon")
    } finally {
      await core.close()
    }
  })

  test(`${appVersion} keeps the native editor and renders a block only for visible content`, async () => {
    document.body.innerHTML = await fixture(file)
    const composer = element(selector)
    const editor = element("[data-codex-composer]")
    const history = document.querySelector("[data-rail-chat-transcript], [data-turn-key]")
    const original = history?.outerHTML
    editor.textContent = "draft"
    editor.tabIndex = 0
    editor.focus()
    const core = await startCore([plugin], { appVersion })
    try {
      const anchor = element(host)
      const block = element(`${host} > div`)
      expect(anchor.nextElementSibling === composer).toBe(true)
      expect(getComputedStyle(anchor).display).toBe("contents")
      expect(getComputedStyle(block).display).toBe("none")
      act(() => {
        shown.set(true)
      })
      expect(block.textContent).toBe("Résumé")
      expect(getComputedStyle(block).display).toBe("block")
      expect(getComputedStyle(block).width).toBe("100%")
      expect(document.activeElement === editor).toBe(true)
      expect(element("[data-codex-composer]") === editor).toBe(true)
      expect(editor.textContent).toBe("draft")
      expect(history?.outerHTML).toBe(original)
      act(() => {
        shown.set(false)
      })
      expect(getComputedStyle(block).display).toBe("none")
      anchor.remove()
      await waitFor(() => {
        expect(composer.previousElementSibling === anchor).toBe(true)
      })
      expect(document.querySelectorAll(host)).toHaveLength(1)
    } finally {
      await core.close()
    }
    expect(document.querySelectorAll(host).length).toBe(0)
    expect(composer.isConnected).toBe(true)
  })
}

test("26.1209 accepts an empty thread and skips home, inert and ambiguous composers", async () => {
  document.body.innerHTML = await fixture("codex-26.1209.22210.html")
  element("[data-rail-chat-transcript]").replaceChildren()
  const root = element("[data-codex-composer-root]")
  root.dataset["composerPlacement"] = "home"
  const core = await startCore([plugin], { appVersion: "26.1209.22210" })
  try {
    expect(document.querySelectorAll(host).length).toBe(0)
    root.dataset["composerPlacement"] = "thread"
    await waitFor(() => {
      expect(document.querySelectorAll(host).length).toBe(1)
    })
    const composer = element("[data-thread-find-composer]")
    composer.setAttribute("inert", "")
    await waitFor(() => {
      expect(document.querySelectorAll(host).length).toBe(0)
    })
    composer.removeAttribute("inert")
    await waitFor(() => {
      expect(document.querySelectorAll(host).length).toBe(1)
    })
    composer.after(composer.cloneNode(true))
    await waitFor(() => {
      expect(document.querySelectorAll(host).length).toBe(0)
    })
  } finally {
    await core.close()
  }
})

test("testCore exposes the public anchor without instance props", async () => {
  const core = testCore()
  shown.set(true)
  const { close } = await core.start(plugin)
  try {
    expect(Anchors.Composer.Above.id).toBe("composer.above")
    expect(core.anchor("composer.above")?.textContent).toBe("Résumé")
  } finally {
    await close()
    core.dispose()
  }
})
