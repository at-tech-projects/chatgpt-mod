import { afterAll, afterEach, expect, mock, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { Board, TrackingView } from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { writable } = await import("@chatgpt-mod/sdk")
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react")
const { TrackerSettings } = await import("../../src/views/settings/tracker.tsx")
afterEach(cleanup)
afterAll(() => GlobalRegistrator.unregister())

const none = (): void => undefined

const show = (options: Partial<TrackingView> = {}) => {
  const view = writable<TrackingView>({
    projectId: "project-demo",
    project: "Atlas",
    source: { kind: "sqlite" },
    tickets: [],
    progress: [],
    selected: null,
    protectedSession: { status: "protected", chatId: "local", reason: "" },
    busy: false,
    error: "",
    more: false,
    concurrency: 3,
    summary: "",
    ...options,
  })
  const configure = mock(none)
  const board = {
    view,
    configure,
    select: none,
    refresh: none,
    loadMore: none,
    protect: none,
    create: none,
    update: none,
    act: none,
    startBatch: none,
    insertSummary: none,
  } satisfies Board
  render(<TrackerSettings board={board} />)
  const patch = (change: Partial<TrackingView>) => {
    act(() => {
      view.set({ ...view.get(), ...change })
    })
  }
  return { configure, patch }
}

const button = (name: string) => screen.getByRole("button", { name })
const click = (name: string) => fireEvent.click(button(name))
const disabled = (name: string) => button(name).hasAttribute("disabled")
const repo = (value: string) =>
  fireEvent.change(screen.getByLabelText("Dépôt GitHub"), { target: { value } })
const pending = () => screen.queryByText("Modifications non enregistrées")
const press = (element: HTMLElement) =>
  act(() => {
    fireEvent.click(element)
    return Promise.resolve()
  })
const source = async (name: RegExp) => {
  await press(screen.getByRole("combobox", { name: "Source des tickets" }))
  await press(screen.getByRole("option", { name }))
}

test("project settings validate the repository, clamp the budget, cancel and reset on project changes", async () => {
  const { configure, patch } = show({ concurrency: 11 })
  expect(pending()).toBeNull()
  expect(disabled("Enregistrer")).toBe(true)
  await source(/^GitHub Issues/u)
  expect(screen.getByRole("group", { name: "Source" }).textContent).toContain("dépôt GitHub")
  expect(pending()).not.toBeNull()
  repo("invalide")
  expect(screen.getByText("Utilisez le format propriétaire/dépôt.")).toBeDefined()
  expect(disabled("Enregistrer")).toBe(true)
  repo("atlas/mobile")
  click("Augmenter le nombre de tâches")
  expect(disabled("Augmenter le nombre de tâches")).toBe(true)
  click("Enregistrer")
  expect(configure).toHaveBeenCalledWith({ kind: "github", repo: "atlas/mobile" }, 12)
  click("Annuler")
  expect(screen.queryByLabelText("Dépôt GitHub")).toBeNull()
  expect(pending()).toBeNull()
  patch({ project: "Second", concurrency: 1 })
  expect(disabled("Réduire le nombre de tâches")).toBe(true)
  await source(/^Markdown/u)
  click("Enregistrer")
  expect(configure).toHaveBeenCalledWith({ kind: "markdown" }, 1)
})
