import { useActiveChat, useReadable } from "@chatgpt-mod/sdk"
import { Button, cssVar, Icon } from "@chatgpt-mod/ui"
import { useId, useState } from "react"

import { canDelegate, type Board } from "../../tracking/board.ts"
import type { Hub } from "../../tracking/hub.ts"
import { sourceKey } from "../model.ts"
import { secondary, StepIcon, surface, truncate } from "../presentation.tsx"
import { RootActions, useReply } from "./root-actions.tsx"
import { rootTickets } from "./root-tickets.ts"

const style = {
  ...surface,
  marginInline: "auto",
  width: "100%",
  maxWidth: 760,
  backgroundColor: cssVar("surface-elevated-secondary"),
  border: "1px solid " + cssVar("border"),
  borderRadius: cssVar("radius-lg"),
}

type Props = { chatId: string; board: Board; open: (full: boolean) => void }

interface ToggleProps {
  summary: ReturnType<typeof rootTickets>
  expanded: boolean
  setExpanded: (expanded: boolean) => void
}

const toggleStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  borderRadius: "inherit",
  paddingInline: 12,
  gap: 8,
  textAlign: "left",
} as const

const Toggle = ({ summary, expanded, setExpanded }: ToggleProps) => {
  const id = useId()
  const { state, title, status, multiple } = summary
  return (
    <Button
      block
      size="lg"
      variant="ghost"
      aria-expanded={expanded}
      aria-label={expanded ? "Replier le pilotage" : "Déplier le pilotage"}
      aria-describedby={id + " " + id + "-status"}
      onClick={() => {
        setExpanded(!expanded)
      }}
      style={toggleStyle}
    >
      {state ? <StepIcon state={state} /> : <Icon name="sidebar" size={14} />}
      <span
        id={id}
        style={{
          ...truncate,
          flex: multiple ? "0 0 auto" : 1,
          fontWeight: cssVar("font-weight-medium"),
        }}
        title={title}
      >
        {title}
      </span>
      <span
        id={id + "-status"}
        style={{
          ...secondary,
          ...truncate,
          marginInlineStart: "auto",
          maxWidth: multiple ? "100%" : "42%",
          fontVariantNumeric: "tabular-nums",
        }}
        title={status}
      >
        {status}
      </span>
      <Icon name={expanded ? "chevron-up" : "chevron-down"} size={14} />
    </Button>
  )
}

export const Digest = ({ board, chatId, open, reply = "" }: Props & { reply?: string }) => {
  const view = useReadable(board.view)
  const [expanded, setExpanded] = useState(false)
  if (view.protectedSession?.chatId !== chatId || !canDelegate(view.protectedSession)) return null
  const summary = rootTickets(view, reply)
  const { current, multiple, state } = summary
  if (view.protectedSession.status !== "guarded" && !state && !view.more) return null
  return (
    <div style={{ backgroundColor: cssVar("surface"), padding: "4px 0 6px" }}>
      <section aria-label="Pilotage des tickets" style={style}>
        <Toggle summary={summary} expanded={expanded} setExpanded={setExpanded} />
        {expanded && (
          <RootActions
            key={sourceKey(view)}
            board={board}
            view={view}
            current={current}
            multiple={multiple || (state !== undefined && !current)}
            reply={reply}
            open={open}
          />
        )}
      </section>
    </div>
  )
}

const Discussion = (props: Props) => <Digest {...props} reply={useReply(props.chatId)} />

const Parent = (props: Props) => {
  const { protectedSession } = useReadable(props.board.view)
  if (protectedSession?.chatId !== props.chatId || !canDelegate(protectedSession)) return null
  return protectedSession.status === "guarded" ? <Discussion {...props} /> : <Digest {...props} />
}

export const RootSummary = ({ hub, open }: { hub: Hub; open: (full: boolean) => void }) => {
  const id = useActiveChat()
  const record = useReadable(hub.boards).get(id ?? "")
  return id !== null && record ? (
    <Parent key={id} board={record.board} chatId={id} open={open} />
  ) : null
}
