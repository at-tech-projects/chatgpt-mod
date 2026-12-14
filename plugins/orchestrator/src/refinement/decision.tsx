import { Button, TextField } from "@chatgpt-mod/ui"
import { useState } from "react"

import { line, secondary, stack } from "../views/presentation.tsx"
import type { Fields } from "./use-sheet.ts"

type Props = Pick<Fields, "state" | "change" | "busy">

const Choice = ({
  state,
  change,
  busy,
  question,
  others,
}: Props & { question: string; others: string[] }) => {
  const [answer, setAnswer] = useState("")
  const decide = (later: boolean) => {
    const questions = others.join("\n")
    const key = later ? "deferred" : "decisions"
    const entry = later ? question : question + " " + answer.trim()
    change({ ...state, questions, [key]: [state[key], entry].filter(Boolean).join("\n") })
  }
  return (
    <div style={stack}>
      <strong>{question}</strong>
      <TextField
        label="Décision pour cette question"
        disabled={busy}
        value={answer}
        onChange={setAnswer}
      />
      <div style={line}>
        <Button
          disabled={busy || !answer.trim()}
          onClick={() => {
            decide(false)
          }}
        >
          Retenir la décision
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            decide(true)
          }}
        >
          Reporter cette question
        </Button>
      </div>
      <span style={secondary}>
        La réponse rejoint les décisions. Reporter déplace la question dans les idées différées.
      </span>
    </div>
  )
}

export const Decision = (props: Props) => {
  const [question, ...others] = props.state.questions
    .split("\n")
    .map((q) => q.trim())
    .filter(Boolean)
  return question === undefined ? null : (
    <Choice {...props} key={question} question={question} others={others} />
  )
}
