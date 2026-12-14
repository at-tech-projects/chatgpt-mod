import { Button, TextArea } from "@chatgpt-mod/ui"
import { useState } from "react"

import type { PanelProps } from "../views/model.ts"
import { secondary, stack } from "../views/presentation.tsx"
import type { RefinementState } from "./state.ts"

interface Props extends PanelProps {
  sheet: RefinementState
  retain: (decisions: string) => void
}

const Finding = ({ view, sheet, retain }: Omit<Props, "board">) => {
  const current = view.investigation
  if (!current || current.result === null || current.result === "") return null
  return (
    <>
      <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{current.result}</div>
      <Button
        disabled={view.busy}
        onClick={() => {
          retain([sheet.decisions, current.question, current.result].filter(Boolean).join("\n\n"))
        }}
      >
        Insérer le constat dans la fiche
      </Button>
    </>
  )
}
const ended = (sheet: RefinementState) => sheet.paused || sheet.conversion !== null
const Explanation = () => (
  <span style={secondary}>
    La question ci-dessous sera transmise à un agent en lecture seule dans une copie du dépôt. Aucun
    ticket ne sera lancé.
  </span>
)
export const Exploration = ({ board, view, sheet, retain }: Props) => {
  const [question, setQuestion] = useState("")
  if (
    !board.explore ||
    view.protectedSession?.status !== "guarded" ||
    (ended(sheet) && view.investigation?.result !== null)
  )
    return null
  const current = view.investigation
  const send = (message: string) => {
    if (!view.busy && board.view.get() === view) board.explore?.(message)
  }
  return (
    <details>
      <summary>Explorer le projet avec un agent</summary>
      <div style={stack}>
        <Explanation />
        {current && <strong>{current.question}</strong>}
        {current?.result === null ? (
          <Button
            disabled={view.busy}
            onClick={() => {
              send("")
            }}
          >
            Interrompre l’exploration
          </Button>
        ) : (
          <>
            <Finding view={view} sheet={sheet} retain={retain} />
            <TextArea
              label="Question sur le projet"
              rows={3}
              value={question}
              onChange={setQuestion}
            />
            <Button
              disabled={view.busy || !question.trim()}
              onClick={() => {
                send(question.trim())
              }}
            >
              Explorer en lecture seule
            </Button>
          </>
        )}
      </div>
    </details>
  )
}
