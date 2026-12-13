import { Badge, Button, cssVar } from "@chatgpt-mod/ui"
import { type ReactNode, useId, useState } from "react"

import type { TicketProgress } from "../board.ts"
import { Markdown } from "./markdown.tsx"
import { readable, stateLabel } from "./model.ts"
import { between, line, muted, secondary, stack, StepIcon } from "./presentation.tsx"

type Step = TicketProgress["steps"][number]
export const specification = "Spécification"

const proofText = (evidence: string) => {
  const text = readable(evidence)
  const prefix = /^(v\d+) · /u.exec(text)
  return prefix === null
    ? { title: "Preuve", text }
    : { title: "Preuve " + prefix[1], text: text.slice(prefix[0].length) }
}

interface StepProps {
  readonly step: Step
  readonly current: boolean
  readonly detail: string
  readonly children?: ReactNode
}

export const StepContent = ({ step, current, detail, children }: StepProps) => {
  const { label, attempt, evidence, state } = step
  const [open, toggle] = useState(current)
  const proofId = useId()
  const proof = proofText(evidence)
  const extra = current ? readable(detail) : ""
  return (
    <div style={{ ...stack, gap: 6 }}>
      <div style={{ ...between, minHeight: 26, gap: 4 }}>
        <span style={{ ...line, gap: 6, color: state === "ready" && !current ? muted : undefined }}>
          <span
            style={{ fontWeight: cssVar(current ? "font-weight-semibold" : "font-weight-medium") }}
          >
            {label}
          </span>
          {attempt > 1 && <Badge size="sm">Passage {attempt}</Badge>}
        </span>
        {proof.text !== "" && (
          <Button
            size="xs"
            style={{ paddingInline: 6 }}
            variant="ghost"
            trailingIcon={open ? "chevron-up" : "chevron-down"}
            aria-label={proof.title + " · " + label}
            aria-expanded={open}
            aria-controls={proofId}
            onClick={() => {
              toggle(!open)
            }}
          >
            {proof.title}
          </Button>
        )}
      </div>
      {children}
      {extra !== "" && extra !== proof.text && (
        <div style={secondary}>
          <Markdown text={extra} />
        </div>
      )}
      {proof.text !== "" && (
        <div id={proofId} hidden={!open}>
          {open && <Markdown text={proof.text} />}
        </div>
      )}
    </div>
  )
}

interface TimelineProps extends TicketProgress {
  readonly contributions?: ReactNode
}

export const Timeline = ({ steps, phase, detail, contributions }: TimelineProps) => (
  <ol aria-label="Étapes" style={{ listStyle: "none", margin: 0, padding: 0 }}>
    {steps.map((step, index) => {
      const current = step.label === phase
      const last = index === steps.length - 1
      return (
        <li
          key={step.label}
          aria-current={current ? "step" : undefined}
          style={{ display: "grid", gridTemplateColumns: "18px minmax(0,1fr)", gap: 8 }}
        >
          <span
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 4,
              paddingTop: 6,
            }}
          >
            <span
              role="img"
              aria-label={stateLabel[step.state]}
              style={{ display: "grid", height: 14, placeItems: "center" }}
            >
              <StepIcon state={step.state} />
            </span>
            {!last && (
              <span style={{ flex: 1, width: 1, background: cssVar("border"), marginBottom: -2 }} />
            )}
          </span>
          <div style={{ paddingBottom: last ? 0 : 10 }}>
            <StepContent
              key={String(step.attempt) + String(current)}
              step={step}
              current={current}
              detail={detail}
            />
            {step.label === specification && contributions}
          </div>
        </li>
      )
    })}
  </ol>
)
