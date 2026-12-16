import { writable } from "@chatgpt-mod/sdk"
import { cleanup, render } from "@testing-library/react"

import { targetOf } from "../../src/agent/target.ts"
import type { Board, TrackingView } from "../../src/tracking/board.ts"
import { Inspector, Overview, Summary } from "../../src/views/index.tsx"
import { AgentView } from "../../src/views/tracking/agent.tsx"
import { Digest } from "../../src/views/tracking/root-summary.tsx"
import { finding, previousDraft } from "./documents.tsx"
import { states, board } from "./states.ts"
import { hostPreview, draftStorage, type Surface } from "./surfaces.ts"

const isState = (name: string): name is keyof typeof states => Object.hasOwn(states, name)
const base = board.view.get()
export const preview = async (name: keyof typeof states | Surface) => {
  cleanup()
  if (!isState(name)) {
    await hostPreview(name)
    return
  }
  const view = writable<TrackingView>({
    ...base,
    worktreesAvailable: true,
    ...states[name],
  })
  const local: Board = {
    ...board,
    view,
    storage: draftStorage(base.projectId),
    archive: board.refresh,
    resolveSave: board.refresh,
    setApproval: board.refresh,
    ...(name === "coordination" ? {} : { createRefinement: board.refresh }),
  }
  if (name === "comparison") await previousDraft(local)
  if (name === "finding") finding(local)
  else if (name === "compact")
    render(
      <div style={{ width: 380, height: 760 }}>
        <Overview
          dashboard
          board={{ ...local, projectOnly: true }}
          layout={{ enabled: true, full: false, toggle: board.refresh }}
        />
      </div>,
    )
  else if (view.get().protectedSession === null) {
    render(
      <div style={{ height: 760 }}>
        <Overview dashboard board={{ ...local, projectOnly: true }} />
      </div>,
    )
  } else if (name === "exchange") {
    const focus = targetOf(view.get(), "A", "142", "dev")
    if (!focus) throw new Error("Missing agent question")
    render(
      <AgentView
        board={local}
        focus={focus}
        live={{ status: "ready", items: [] }}
        onReturn={board.refresh}
      />,
    )
  } else if (name === "summary") render(<Summary board={local} onOpen={board.refresh} />)
  else if (name === "root" || name === "pendingQuestion") {
    render(
      <Digest
        board={local}
        chatId="A"
        open={board.refresh}
        reply="Restaurer le brouillon du ticket #142 dès la reconnexion."
      />,
    )
  } else
    render(
      <div style={{ width: 400 }}>
        <Inspector board={local} />
      </div>,
    )
}
