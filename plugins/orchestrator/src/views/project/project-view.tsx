import { useChats, useReadable, useActiveChat } from "@chatgpt-mod/sdk"
import { Button, ListRow, SegmentedControl, cssVar } from "@chatgpt-mod/ui"
import { useState } from "react"

import type { OpenSession } from "../../project/navigation.tsx"
import type { Board } from "../../tracking/board.ts"
import type { Hub } from "../../tracking/hub.ts"
import { countLabel } from "../model.ts"
import { between, heading, pane, secondary, stack } from "../presentation.tsx"
import { Overview } from "../tracking/overview.tsx"
import { Inventory } from "./inventory.tsx"

interface Props {
  board: Board
  hub: Hub
  open: OpenSession
}
interface Session {
  id: string
  name: string
}
const sessionList = (known: readonly Session[], ids: readonly string[]) => {
  const names = new Map(known.map((row) => [row.id, row.name]))
  return [...new Set(ids)].map((id, index) => ({
    id,
    name: names.get(id) ?? "Session " + String(index + 1),
  }))
}

const pages = [
  { label: "Tickets", value: "tickets" },
  { label: "Sessions", value: "sessions" },
  { label: "Copies de travail", value: "trees" },
] as const
const useProject = ({ board, hub, open }: Props) => {
  const view = useReadable(board.view)
  const chats = useChats({ projectId: view.projectId })
  const current = useActiveChat()
  const monitors = useReadable(hub.boards)
  const [page, setPage] = useState<string>("tickets")
  const known =
    chats.status === "ready" ? chats.value.map((c) => ({ id: c.id, name: c.title })) : []
  const sessions = sessionList(
    known,
    [
      ...(view.library?.book.sessions ?? []),
      ...(view.library?.history.map((row) => row.chatId) ?? []),
      ...[...monitors.values()]
        .filter(
          (m) =>
            m.location.projectId === view.projectId &&
            m.board.view.get().protectedSession?.status === "guarded",
        )
        .map((m) => m.location.chatId ?? ""),
    ].filter(Boolean),
  )
  const ids = sessions.map((s) => s.id)
  const toSession = (id: string) => {
    const prior =
      view.library?.history.find(
        (row) => row.progress === view.progress.find((p) => p.id === id),
      ) ?? view.library?.history.find((row) => row.progress.id === id)
    const destination =
      prior?.chatId ?? (current !== null && ids.includes(current) ? current : null)
    open(destination, id)
  }
  return { page, setPage, ids, known, sessions, toSession, view }
}
const SessionsList = ({
  sessions,
  view,
  open,
}: Pick<ReturnType<typeof useProject>, "sessions" | "view"> & Pick<Props, "open">) => (
  <section style={{ ...stack, padding: 22 }}>
    <div style={between}>
      <h2 style={heading}>Sessions du projet</h2>
      <Button
        icon="plus"
        onClick={() => {
          open(null)
        }}
      >
        Nouvelle session
      </Button>
    </div>
    {sessions.length === 0 && <div style={secondary}>Aucune session suivie pour ce projet.</div>}
    {sessions.map((s) => (
      <ListRow
        key={s.id}
        label={s.name}
        meta={countLabel(
          view.library?.history.filter((row) => row.chatId === s.id).length ?? 0,
          "ticket",
          "tickets",
        )}
        onClick={() => {
          open(s.id)
        }}
      />
    ))}
  </section>
)

export const ProjectView = (props: Props) => {
  const { page, setPage, ids, known, sessions, toSession, view } = useProject(props)
  const { hub, open, board } = props
  return (
    <div style={{ ...pane, display: "flex", flexDirection: "column" }}>
      <header
        style={{ ...between, padding: "10px 18px", borderBottom: "1px solid " + cssVar("border") }}
      >
        <strong>{view.project}</strong>
        <SegmentedControl
          label="Détails du projet"
          options={[...pages]}
          value={page}
          onChange={setPage}
        />
      </header>
      <div style={{ display: page === "tickets" ? "block" : "none", flex: 1, minHeight: 0 }}>
        <Overview board={board} dashboard onSession={toSession} />
      </div>
      {page === "sessions" && <SessionsList sessions={sessions} view={view} open={open} />}
      {page === "trees" && (
        <Inventory
          hub={hub}
          projectId={view.projectId}
          refresh={view.progress}
          ids={[...new Set([...ids, ...known.map((c) => c.id)])]}
        />
      )}
    </div>
  )
}
