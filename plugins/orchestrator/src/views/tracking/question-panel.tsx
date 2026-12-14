import { Button, cssVar, TextArea } from "@chatgpt-mod/ui"
import { useState } from "react"

import type { Target } from "../../agent/target.ts"
import { keepScope, type AgentQuestion } from "../../tracking/board.ts"
import { Markdown } from "../markdown.tsx"
import { blockReason, type Item, type PanelProps } from "../model.ts"
import { ErrorMessage, line, secondary, stack } from "../presentation.tsx"
import { useTicketActions, wrapButton } from "./actions.tsx"

interface Props extends PanelProps, Item {
  readonly question: AgentQuestion
  readonly target: Target | undefined
  readonly inAgent: boolean
}

const text = { whiteSpace: "pre-wrap", userSelect: "text" } as const

const OpenAgent = ({ board, view, ticket, question, inAgent }: Props) => {
  if (inAgent || !board.openAgent) return null
  const open = () => {
    if (board.view.get() === view) board.openAgent?.(ticket.id, question.taskId)
  }
  return (
    <Button size="sm" variant="soft" style={wrapButton} onClick={open}>
      Je veux en discuter
    </Button>
  )
}

const ScopeChange = (props: Props) => {
  const { dialog, disabled, run } = useTicketActions(props)
  const { board, view, ticket, question, target } = props
  const keep = () => {
    if (target && board.view.get() === view)
      board.act(ticket.id, "answer", keepScope, question.taskId, target)
  }
  return (
    <div style={{ ...stack, gap: 6 }}>
      <div>
        Le périmètre change. Dans Suivi, vous pouvez préparer un ticket lié. Pour remplacer
        l’objectif actuel, arrêtez tout le ticket et attendez la confirmation de l’arrêt.
      </div>
      <div style={line}>
        <OpenAgent {...props} />
        <Button size="sm" disabled={view.busy || question.discussing === true} onClick={keep}>
          Conserver le périmètre actuel
        </Button>
        <Button
          size="sm"
          color="danger"
          variant="soft"
          disabled={disabled("stop")}
          onClick={() => {
            run("stop")
          }}
        >
          Arrêter le ticket
        </Button>
      </div>
      {dialog}
    </div>
  )
}

const responsePanel = {
  borderTop: "1px solid " + cssVar("border"),
  paddingBlockStart: 12,
  marginBlockStart: 8,
}
const Exchange = ({ dialogue = [] }: AgentQuestion) => (
  <div style={stack} aria-live="polite">
    {dialogue.map(({ prompt, reply }, index) => (
      <div key={index} style={{ ...stack, gap: 4 }}>
        <span style={secondary}>Vous</span>
        <div
          style={{
            ...text,
            backgroundColor: cssVar("surface-elevated-secondary"),
            padding: "8px 12px",
            borderRadius: cssVar("radius-lg"),
          }}
        >
          {prompt}
        </div>
        <span style={{ ...secondary, marginBlockStart: 6 }}>Agent</span>
        <Markdown text={reply} />
      </div>
    ))}
  </div>
)

const Compose = (props: Props & { action: "answer" | "discuss" }) => {
  const { board, view, ticket, question, target, action, inAgent } = props
  const [note, setNote] = useState("")
  const discuss = action === "discuss"
  const disabled = view.busy || question.discussing === true
  const send = () => {
    if (disabled || !target || !note.trim() || board.view.get() !== view) return
    board.act(ticket.id, action, note.trim(), question.taskId, target)
  }
  return (
    <div style={{ ...stack, gap: 6, ...(!discuss && inAgent ? responsePanel : {}) }}>
      <TextArea
        label={discuss ? "Message à l’agent" : "Réponse"}
        placeholder={discuss ? "Demander une précision…" : "Indiquer la décision à appliquer…"}
        description={
          discuss
            ? "Échange en lecture seule. La mission reste en attente."
            : inAgent
              ? "Répondre relance la mission avec votre décision."
              : undefined
        }
        value={note}
        onChange={setNote}
        rows={2}
        disabled={disabled}
      />
      <div style={line}>
        <Button
          size="sm"
          variant="solid"
          color="primary"
          onClick={send}
          disabled={disabled || note.trim() === ""}
        >
          {discuss ? "Envoyer" : "Répondre"}
        </Button>
        <OpenAgent {...props} />
      </div>
    </div>
  )
}

const Actions = (props: Props) => {
  const { question, target, view, ticket, inAgent } = props
  if (!target) return <ErrorMessage error="Mission indisponible. Actualisez le suivi." />
  const reason =
    view.worktreesAvailable === false
      ? "Rétablissez l’accès au dépôt pour continuer."
      : blockReason(view, ticket.id)
  if (reason) return <ErrorMessage error={reason} />
  return (
    <>
      {question.discussing === true && (
        <div role="status" style={secondary}>
          L’agent prépare sa réponse…
        </div>
      )}
      {inAgent && <Compose key={question.dialogue?.length ?? 0} {...props} action="discuss" />}
      {question.scopeChange ? <ScopeChange {...props} /> : <Compose {...props} action="answer" />}
    </>
  )
}

export const QuestionPanel = (props: Props) => {
  const { question, target, inAgent } = props
  const key = JSON.stringify([target, question.question, question.context, question.scopeChange])
  return (
    <div style={{ ...stack, gap: 8 }}>
      <strong style={{ ...text, fontWeight: cssVar("font-weight-medium") }}>
        {question.question}
      </strong>
      {question.context && <div style={{ ...secondary, ...text }}>{question.context}</div>}
      {inAgent && <Exchange {...question} />}
      <Actions key={key} {...props} />
    </div>
  )
}
