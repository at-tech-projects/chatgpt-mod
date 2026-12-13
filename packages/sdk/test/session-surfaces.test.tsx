import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import {
  Anchors,
  definePlugin,
  mount,
  PluginContext,
  replaceSurface,
  type SessionSurfaceProps,
  SessionSurfaces,
  Slots,
  type Support,
  useService,
  useSessionSurface,
} from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { act } from "@testing-library/react"
import { Effect, Schema } from "effect"
import { useLayoutEffect } from "react"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const View = ({ chatId }: SessionSurfaceProps) => {
  const { id } = useService(PluginContext)
  const { status } = useSessionSurface("agent")
  return <output>{`${id} ${chatId} ${status}`}</output>
}

const participant = (id: string, component = View) => {
  let controls: ReturnType<typeof useSessionSurface> | undefined
  let registration: Support | undefined
  const Switch = () => {
    const current = useSessionSurface("agent")
    useLayoutEffect(() => {
      controls = current
    })
    return <output>{current.status}</output>
  }
  const plugin = definePlugin({
    id,
    inject: [Slots, SessionSurfaces],
    config: Schema.Struct({}),
    setup: () =>
      Effect.gen(function* () {
        registration = yield* replaceSurface("agent", component)
        yield* mount(Anchors.Window.TitleBar, Switch)
      }),
  })
  const read = () => {
    if (controls === undefined) throw new Error("Missing session surface controls")
    return controls
  }
  return { plugin, read, registration: () => registration }
}

test("one owner per chat, stale actions rejected, reservation kept while unavailable", async () => {
  const core = testCore()
  const a = participant("first")
  const b = participant("second")
  const { close } = await core.start(a.plugin, b.plugin)
  try {
    expect(a.registration()?._tag).toBe("Supported")
    expect(a.read().status).toBe("unavailable")
    expect((await act(a.read().enable))._tag).toBe("Unsupported")
    core.showChat("A")
    expect(a.read().status).toBe("native")
    const first = a.read()
    expect((await act(first.enable))._tag).toBe("Supported")
    const shown = core.surface.view()
    expect(shown?.textContent).toBe("first A replaced")
    await act(first.enable)
    expect(core.surface.view()).toBe(shown)
    expect(b.read().status).toBe("conflict")
    expect((await act(b.read().enable))._tag).toBe("Unsupported")
    expect((await act(b.read().disable))._tag).toBe("Unsupported")
    expect(core.surface.view()).toBe(shown)

    core.showChat("B")
    expect(core.surface.view()).toBeNull()
    expect(a.read().enabled).toBe(false)
    expect((await act(first.enable))._tag).toBe("Unsupported")
    expect((await act(first.disable))._tag).toBe("Unsupported")
    await act(b.read().enable)
    expect(core.surface.view()?.textContent).toBe("second B replaced")
    core.showChat(null)
    expect(core.surface.view()).toBeNull()
    core.showChat("A")
    expect(core.surface.view()?.textContent).toBe("first A replaced")

    core.surface.setAvailable(false)
    expect(core.surface.view()).toBeNull()
    expect(a.read().status).toBe("unavailable")
    expect(a.read().enabled).toBe(true)
    core.surface.setAvailable(true)
    expect(core.surface.view()?.textContent).toBe("first A replaced")
    core.surface.setAvailable(false)
    await act(a.read().disable)
    core.surface.setAvailable(true)
    expect(core.surface.view()).toBeNull()
    expect(b.read().status).toBe("native")
    core.showChat("B")
    expect(core.surface.view()?.textContent).toBe("second B replaced")
  } finally {
    await close()
  }
  core.showChat("A")
  core.showChat("B")
  expect(core.surface.view()).toBeNull()
  expect((await act(b.read().enable))._tag).toBe("Unsupported")
})

test("unsupported builds, missing targets and blank chat ids never mount", async () => {
  const core = testCore({ unsupported: ["agent"] })
  const a = participant("first")
  const { close } = await core.start(a.plugin)
  try {
    core.showChat("A")
    expect(a.registration()?._tag).toBe("Unsupported")
    expect(a.read().status).toBe("unavailable")
    expect((await act(a.read().enable))._tag).toBe("Unsupported")
    expect(core.surface.view()).toBeNull()
  } finally {
    await close()
  }

  const other = testCore()
  const b = participant("second")
  const started = await other.start(b.plugin)
  try {
    other.showChat(" ")
    expect((await act(b.read().enable))._tag).toBe("Unsupported")
    other.surface.setAvailable(false)
    other.showChat("A")
    expect((await act(b.read().enable))._tag).toBe("Unsupported")
    other.surface.setAvailable(true)
    expect(other.surface.view()).toBeNull()
  } finally {
    await started.close()
  }
})

test("failed views release ownership, with no automatic retry after navigation", async () => {
  const core = testCore()
  const a = participant("broken", () => {
    throw new Error("Broken view")
  })
  const b = participant("second")
  const { close } = await core.start(a.plugin, b.plugin)
  try {
    core.showChat("A")
    await act(a.read().enable)
    expect(a.read().status).toBe("error")
    expect(a.read().enabled).toBe(false)
    expect(core.surface.view()).toBeNull()
    core.showChat("B")
    expect(b.read().status).toBe("native")
    core.showChat("A")
    expect(core.surface.view()).toBeNull()
    await act(b.read().enable)
    expect(core.surface.view()?.textContent).toBe("second A replaced")
  } finally {
    await close()
  }
})
