import { render, waitFor } from "@testing-library/react"

import { Exploration } from "../../src/refinement/exploration.tsx"
import { initialState } from "../../src/refinement/state.ts"
import type { Board } from "../../src/tracking/board.ts"
import { Editor } from "../../src/views/tracking/editor.tsx"
import { click } from "../fixture.ts"

export const finding = (board: Board) => {
  const sheet = initialState("Restaurer les brouillons", "Saisie personnelle")
  render(
    <div style={{ width: 660, margin: "24px auto" }}>
      <Exploration
        board={{ ...board, explore: board.refresh }}
        view={board.view.get()}
        sheet={sheet}
        retain={board.refresh}
      />
    </div>,
  )
}

// Save through the editor so the fixture follows the same storage format as the plugin.
export const previousDraft = async (board: Board) => {
  const view = board.view.get()
  const [ticket] = view.tickets
  if (!ticket) throw new Error("Missing draft ticket")
  const editor = render(
    <Editor
      board={board}
      view={view}
      initial={{ ...ticket, body: "**Restaurer** le texte à la reconnexion.", version: "0" }}
      close={board.refresh}
    />,
  )
  const save = editor.getByRole("button", { name: "Garder un brouillon" })
  await waitFor(() => {
    if (save.hasAttribute("disabled")) throw new Error("Draft not ready")
  })
  await click(save)
  await editor.findByRole("button", { name: "Reprendre le brouillon" })
  editor.unmount()
}
