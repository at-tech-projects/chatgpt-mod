import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"

import {
  Anchors,
  definePlugin,
  mount,
  replaceSurface,
  type SessionSurfaceProps,
  SessionSurfaces,
  Slots,
  useSessionSurface,
} from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"
import { useState } from "react"

// React DOM detects input support and captures queueMicrotask at import time.
// Keep Bun's queue across reruns. Happy DOM's queue stops when its window closes.
const enqueue = globalThis.queueMicrotask
GlobalRegistrator.register()
globalThis.queueMicrotask = enqueue
const { act, fireEvent, waitFor, waitForElementToBeRemoved, within } =
  await import("@testing-library/react")
const { makeCodexAdapter } = await import("@chatgpt-mod/codex-adapter")
const { TextField } = await import("@chatgpt-mod/ui")
const { fixture, startCore } = await import("../harness.ts")

let page = ""
beforeAll(async () => {
  page = await fixture("26-1201/codex.html")
})
beforeEach(() => {
  document.body.innerHTML = page
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const element = (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector)
  if (found === null) throw new Error(`Missing fixture element ${selector}`)
  return found
}
const native = () => element("[data-composer-layout]")
const surface = '[data-chatgpt-mod-surface="agent"]'
const views = () => document.querySelectorAll(surface)
const status = (id = "alpha") => element(`button[aria-label="${id}"]`).textContent
const toggle = (id = "alpha") => {
  fireEvent.click(element(`button[aria-label="${id}"]`))
}
const custom = () => within(element(surface))

const example = (id = "alpha", sent: Array<string> = [], anchor = Anchors.Window.TitleBar) => {
  const Control = () => {
    const { chatId, enabled, status: state, enable, disable } = useSessionSurface("agent")
    if (enabled && anchor === Anchors.Composer.Toolbar) return null
    const change = () => {
      void (enabled ? disable() : enable())
    }
    return (
      <button type="button" aria-label={id} onClick={change}>
        {`${chatId ?? "-"} ${state}`}
      </button>
    )
  }
  const Composer = ({ chatId }: SessionSurfaceProps) => {
    const [broken, setBroken] = useState(false)
    const [text, setText] = useState("")
    const { disable } = useSessionSurface("agent")
    if (broken) throw new Error("Broken composer")
    const submit = () => {
      sent.push(`${id} ${chatId} ${text}`)
    }
    const back = () => {
      void disable()
    }
    const fail = () => {
      setBroken(true)
    }
    return (
      <>
        <TextField
          label="Draft"
          value={text}
          onChange={setText}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit()
          }}
        />
        <button type="button" onClick={submit}>
          Send
        </button>
        <button type="button" onClick={back}>
          Back
        </button>
        <button type="button" onClick={fail}>
          Break
        </button>
      </>
    )
  }
  return definePlugin({
    id,
    inject: [Slots, SessionSurfaces],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        yield* replaceSurface("agent", Composer)
        yield* mount(anchor, Control)
      }),
  })
}

const switchChat = (id: string) => {
  for (const row of document.querySelectorAll<HTMLElement>("[data-app-action-sidebar-thread-id]")) {
    row.dataset["appActionSidebarThreadActive"] = String(
      row.dataset["appActionSidebarThreadId"] === `local:${id}`,
    )
  }
  element("[data-response-update-thread]").dataset["responseUpdateThread"] = id
}

test("the replacement owns the composer only in A, then restores focus, draft and actions", async () => {
  const sent: Array<string> = []
  const { close } = await startCore([example("alpha", sent)])
  const layout = native()
  const initial = layout.outerHTML
  const editor = element("[data-codex-composer]")
  const button = element("#composer-leading button")
  const nativeActions: Array<string> = []
  const record = (event: Event) => {
    nativeActions.push(event.type)
  }
  button.addEventListener("click", record)
  editor.addEventListener("keydown", record)
  element("main").addEventListener("keydown", record)
  element("main").addEventListener("click", record)
  try {
    expect(status()).toBe("chat-1 native")
    button.focus()
    toggle()
    expect(views()).toHaveLength(1)
    expect(document.activeElement).toBe(element(surface))
    expect(layout.hasAttribute("inert")).toBe(true)
    expect(getComputedStyle(layout).display).toBe("none")
    expect(element("[data-history-message-id=msg-1]").textContent).toContain("Réponse")
    fireEvent.click(button)
    fireEvent.keyDown(editor, { key: "Enter" })
    const draft = custom().getByRole("textbox")
    fireEvent.change(draft, { target: { value: "Hello" } })
    fireEvent.keyDown(draft, { key: "Enter" })
    fireEvent.click(custom().getByText("Send"))
    expect(sent).toEqual(["alpha chat-1 Hello", "alpha chat-1 Hello"])
    expect(nativeActions).toEqual([])
    fireEvent.click(custom().getByText("Back"))
    expect(views()).toHaveLength(0)
    expect(layout.outerHTML).toBe(initial)
    expect(document.activeElement).toBe(button)

    toggle()
    const stale = custom().getByText("Send")
    switchChat("chat-2")
    fireEvent.click(stale)
    await waitFor(() => {
      expect(status()).toBe("chat-2 native")
      expect(views()).toHaveLength(0)
    })
    expect(sent).toHaveLength(2)
    expect(layout.outerHTML).toBe(initial)
    fireEvent.click(button)
    expect(nativeActions).toEqual(["click", "click"])
    switchChat("chat-1")
    await waitFor(() => {
      expect(status()).toBe("chat-1 replaced")
      expect(views()).toHaveLength(1)
    })
    expect(element("[data-codex-composer]")).toBe(editor)
    expect(editor.textContent).toBe("Bonjour")
  } finally {
    await close()
  }
  expect(views()).toHaveLength(0)
  expect(layout.outerHTML).toBe(initial)
  expect(getComputedStyle(layout).display).not.toBe("none")
  fireEvent.keyDown(editor, { key: "Enter" })
  expect(nativeActions).toEqual(["click", "click", "keydown", "keydown"])
})

test("a remounted toolbar trigger falls back to the original editor only in the same chat", async () => {
  const { close } = await startCore([example("pilot", [], Anchors.Composer.Toolbar)])
  const editor = element("[data-codex-composer]")
  const open = () => {
    const trigger = element('button[aria-label="pilot"]')
    trigger.focus()
    fireEvent.click(trigger)
    expect(trigger.isConnected).toBe(false)
    const back = custom().getByText("Back")
    back.focus()
    return back
  }
  try {
    fireEvent.click(open())
    expect(document.activeElement).toBe(editor)

    const back = open()
    const elsewhere = element("#titlebar-controls button")
    elsewhere.focus()
    fireEvent.click(back)
    expect(document.activeElement).toBe(elsewhere)

    const afterUpdate = open()
    editor.replaceWith(editor.cloneNode(true))
    fireEvent.click(afterUpdate)
    expect(document.activeElement).toBe(document.body)

    open()
    switchChat("chat-2")
    await waitFor(() => {
      expect(views()).toHaveLength(0)
    })
    expect(document.activeElement).not.toBe(element("[data-codex-composer]"))
  } finally {
    await close()
  }
})

test("50 activation cycles preserve the native controls and leave no duplicate actions", async () => {
  const sent: Array<string> = []
  const { close } = await startCore([example("alpha", sent)])
  const layout = native()
  const original = layout.outerHTML
  const button = element("#composer-leading button")
  let clicks = 0
  button.addEventListener("click", () => {
    clicks += 1
  })
  try {
    for (let cycle = 0; cycle < 50; cycle++) {
      toggle()
      expect(views()).toHaveLength(1)
      fireEvent.click(button)
      fireEvent.click(custom().getByText("Send"))
      toggle()
      expect(views()).toHaveLength(0)
      expect(layout.outerHTML).toBe(original)
      fireEvent.click(button)
    }
    expect(sent).toHaveLength(50)
    expect(clicks).toBe(50)
  } finally {
    await close()
  }
})

test("conflicts, plugin unload and reload never duplicate or inherit an active view", async () => {
  const alpha = example()
  const { host, close } = await startCore([alpha, example("beta")])
  try {
    toggle()
    const original = element(surface)
    toggle("beta")
    expect(status("beta")).toBe("chat-1 conflict")
    expect(element(surface)).toBe(original)
    await act(() => Effect.runPromise(host.unload(alpha.id)))
    expect(views()).toHaveLength(0)
    expect(status("beta")).toBe("chat-1 native")
    expect(native().hasAttribute("inert")).toBe(false)
    await act(() => Effect.runPromise(host.load(alpha, {})))
    expect(status()).toBe("chat-1 native")
    toggle("beta")
    expect(status()).toBe("chat-1 conflict")
    expect(views()).toHaveLength(1)
  } finally {
    await close()
  }
})

test("missing, recycled or ambiguous targets suspend the view until evidence agrees again", async () => {
  const { close } = await startCore([example()])
  const main = element("main")
  const layout = native()
  const original = layout.outerHTML
  const copy = layout.cloneNode(true)
  const response = element("[data-response-update-thread]")
  const unavailable = () =>
    waitFor(() => {
      expect(views()).toHaveLength(0)
      expect(status()).toBe("chat-1 unavailable")
      expect(layout.outerHTML).toBe(original)
    })
  const restored = () =>
    waitFor(() => {
      expect(views()).toHaveLength(1)
      expect(element(surface).nextElementSibling).toBe(native())
      expect(status()).toBe("chat-1 replaced")
    })
  try {
    toggle()
    layout.remove()
    await unavailable()
    main.append(layout)
    await restored()
    main.append(copy)
    await unavailable()
    layout.remove()
    await restored()
    const old = element(surface)
    old.remove()
    await restored()
    expect(element(surface)).not.toBe(old)
    response.dataset["responseUpdateThread"] = "chat-2"
    await unavailable()
    expect(native().outerHTML).toBe(original)
    response.dataset["responseUpdateThread"] = "chat-1"
    await restored()
    response.dataset["responseUpdateHost"] = "remote"
    await unavailable()
    response.dataset["responseUpdateHost"] = "local"
    await restored()
    element("[data-codex-composer]").setAttribute("contenteditable", "false")
    await unavailable()
    element("[data-codex-composer]").setAttribute("contenteditable", "true")
    await restored()
    const other = element('[data-app-action-sidebar-thread-id="local:chat-2"]')
    other.dataset["appActionSidebarThreadActive"] = "true"
    await unavailable()
    other.dataset["appActionSidebarThreadActive"] = "false"
    await restored()
  } finally {
    await close()
  }
  expect(views()).toHaveLength(0)
  expect(native().outerHTML).toBe(original)
})

test("recycling a mounted subtree cannot copy a second host or leave an inert composer", async () => {
  const { close } = await startCore([example()])
  const layout = native()
  const original = layout.outerHTML
  const main = element("main")
  try {
    toggle()
    // The observer drops the cloned markup before React commits the new interactive root.
    await act(async () => {
      main.replaceWith(main.cloneNode(true))
      await waitForElementToBeRemoved(element(surface))
    })
    expect(layout.outerHTML).toBe(original)
    expect(views()).toHaveLength(1)
    fireEvent.click(custom().getByRole("button", { name: "Back" }))
    expect(views()).toHaveLength(0)
    expect(native().outerHTML).toBe(original)
    native().setAttribute("inert", "")
    toggle()
    toggle()
    expect(native().hasAttribute("inert")).toBe(true)
  } finally {
    await close()
  }
})

test("a sidebar id alone, home and a fallback profile cannot enable a replacement", async () => {
  const response = element("[data-response-update-thread]")
  const message = element("[data-history-message-id=msg-1]")
  response.remove()
  const { host, close } = await startCore([example()])
  try {
    toggle()
    expect(status()).toBe("chat-1 unavailable")
    expect(views()).toHaveLength(0)
    const editor = element("[data-codex-composer]")
    editor.dataset["placeholderIsLabel"] = "true"
    message.append(response)
    await waitFor(() => {
      expect(status()).toBe("chat-1 unavailable")
    })
    toggle()
    expect(views()).toHaveLength(0)
    delete editor.dataset["placeholderIsLabel"]
    await waitFor(() => {
      expect(status()).toBe("chat-1 native")
    })
    toggle()
    expect(views()).toHaveLength(1)
    const adapter = makeCodexAdapter({ bridge: undefined, windowPanel: null })
    await act(() => Effect.runPromise(host.unload(adapter.id)))
    expect(views()).toHaveLength(0)
    expect(native().hasAttribute("inert")).toBe(false)
    await act(() => Effect.runPromise(host.load(adapter, { appVersion: "99.0", settings: {} })))
    toggle()
    expect(status()).toBe("chat-1 unavailable")
    expect(views()).toHaveLength(0)
    expect(native().hasAttribute("inert")).toBe(false)
  } finally {
    await close()
  }
})

test("a render failure restores the native tree and leaves retry to the user", async () => {
  const { close } = await startCore([example()])
  const original = native().outerHTML
  try {
    toggle()
    fireEvent.click(custom().getByText("Break"))
    await waitFor(() => {
      expect(status()).toBe("chat-1 error")
      expect(views()).toHaveLength(0)
      expect(document.body.textContent).toContain("Le compositeur natif a été rétabli.")
    })
    expect(native().outerHTML).toBe(original)
    toggle()
    expect(views()).toHaveLength(1)
    expect(status()).toBe("chat-1 replaced")
  } finally {
    await close()
  }
})
