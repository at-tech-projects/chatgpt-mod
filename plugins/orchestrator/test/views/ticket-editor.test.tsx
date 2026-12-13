import { afterAll, afterEach, expect, mock, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import type { Board, TrackingView } from "../../src/tracking/board.ts"

GlobalRegistrator.register()
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react")
const { Inspector, Overview } = await import("../../src/views/index.tsx")
const { Add } = await import("../../src/views/tracking/tickets.tsx")
const { Edit } = await import("../../src/views/tracking/editor.tsx")
const { contributionBoard, ticket } = await import("../contribution-board.tsx")
afterEach(cleanup)
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const github = { kind: "github", repo: "atlas/mobile" } as const
const pencil = "Modifier le ticket"
const button = (name: string) => screen.getByRole("button", { name })
const draft = "Notes privées"

const fixture = (source?: TrackingView["source"]) => {
  const base = contributionBoard()
  const board = {
    ...base,
    create: mock<Board["create"]>(base.create),
    update: mock<Board["update"]>(base.update),
  }
  const patch = (change: Partial<TrackingView>) => {
    act(() => {
      board.view.set({ ...board.view.get(), ...change })
    })
  }
  patch({ source: source ?? base.view.get().source, selected: ticket.id })
  return { board, patch }
}

const open = (action: "create" | "update") => {
  if (action === "create") {
    fireEvent.click(button("Ajouter"))
    fireEvent.click(screen.getByRole("menuitem", { name: "Nouveau ticket" }))
  } else fireEvent.click(button(pencil))
  fireEvent.change(screen.getByLabelText("Titre"), { target: { value: draft } })
}

for (const action of ["create", "update"] as const) {
  const save = action === "create" ? "Créer" : "Enregistrer"
  const publish = save + " sur GitHub"

  test(action + " discards a draft across same-name projects and tracking instances", () => {
    const { board, patch } = fixture()
    const ui = render(<Inspector board={board} />)
    open(action)
    patch({ projectId: "other" })
    expect(screen.queryAllByRole("dialog").length).toBe(0)
    patch({ projectId: "project" })
    expect(screen.queryAllByDisplayValue(draft).length).toBe(0)
    open(action)
    const next = fixture().board
    ui.rerender(<Inspector board={next} />)
    expect(screen.queryAllByRole("dialog").length).toBe(0)
    expect(board[action]).not.toHaveBeenCalled()
    expect(next[action]).not.toHaveBeenCalled()
  })

  test(action + " preserves a GitHub draft across repository casing changes", () => {
    const { board, patch } = fixture(github)
    render(<Inspector board={board} />)
    open(action)
    patch({ source: { ...github, repo: "Atlas/Mobile" } })
    expect(screen.getByDisplayValue(draft)).toBeDefined()
    fireEvent.click(button(publish))
    expect(board[action]).toHaveBeenCalledTimes(1)
  })

  test(
    action + " rejects a stale click before rendering GitHub and a later repository switch",
    () => {
      const { board, patch } = fixture()
      const panel = () =>
        action === "create" ? (
          <Add board={board} view={board.view.get()} />
        ) : (
          <Edit board={board} view={board.view.get()} ticket={ticket} />
        )
      const ui = render(panel())
      open(action)
      patch({ source: github })
      fireEvent.click(button(save))
      expect(board[action]).not.toHaveBeenCalled()
      ui.rerender(panel())
      expect(screen.queryAllByRole("dialog").length).toBe(0)
      open(action)
      patch({ source: { ...github, repo: "atlas/other" } })
      ui.rerender(panel())
      expect(screen.queryAllByRole("dialog").length).toBe(0)
      open(action)
      fireEvent.click(button(publish))
      expect(board[action]).toHaveBeenCalledTimes(1)
    },
  )

  test(action + " only sends once for two clicks before the next render", () => {
    const { board } = fixture()
    render(<Inspector board={board} />)
    open(action)
    const submit = button(save)
    act(() => {
      submit.click()
      submit.click()
    })
    expect(board[action]).toHaveBeenCalledTimes(1)
  })

  test(action + " retains a blocked GitHub draft even after a refresh clears the error", () => {
    const { board, patch } = fixture(github)
    board[action].mockImplementation(() => {
      board.view.set({ ...board.view.get(), busy: true })
    })
    render(<Inspector board={board} />)
    open(action)
    fireEvent.click(button(publish))
    patch({ busy: false, error: "Écriture non confirmée. Vérifiez la source." })
    patch({ error: "" })
    expect(screen.getByDisplayValue(draft)).toBeDefined()
    expect(button(publish).hasAttribute("disabled")).toBe(true)
    fireEvent.click(button(publish))
    expect(board[action]).toHaveBeenCalledTimes(1)
  })
}

test("a confirmed refusal allows a corrected draft on the original project only", () => {
  const { board, patch } = fixture()
  board.create.mockImplementation(() => {
    board.view.set({ ...board.view.get(), busy: true, error: "" })
  })
  render(<Inspector board={board} />)
  open("create")
  fireEvent.click(button("Créer"))
  patch({ busy: false, error: "Vérifiez le titre." })
  expect(screen.getByDisplayValue(draft)).toBeDefined()
  fireEvent.change(screen.getByLabelText("Titre"), { target: { value: "Titre corrigé" } })
  fireEvent.click(button("Créer"))
  expect(board.create).toHaveBeenLastCalledWith("Titre corrigé", "")
  patch({ busy: false })
  expect(screen.queryAllByRole("dialog").length).toBe(0)
})

test("a ticket without a version has no editor in the inspector or overview", () => {
  const { board, patch } = fixture()
  const ui = render(<Inspector board={board} />)
  open("update")
  patch({ tickets: [{ ...ticket, version: "" }] })
  expect(screen.queryAllByRole("button", { name: pencil }).length).toBe(0)
  expect(screen.queryAllByRole("dialog").length).toBe(0)
  ui.rerender(<Overview board={board} />)
  expect(screen.queryAllByRole("button", { name: pencil }).length).toBe(0)
  expect(board.update).not.toHaveBeenCalled()
  patch({ tickets: [ticket] })
  expect(button(pencil)).toBeDefined()
  expect(screen.queryAllByDisplayValue(draft).length).toBe(0)
})
