import { useReadable } from "@chatgpt-mod/sdk"
import { Badge, Button, cssVar, Icon } from "@chatgpt-mod/ui"

import type { AgentFeed, AgentFocus, Target } from "../agent-focus.ts"
import { agentProgress, type Board, canDelegate, type TrackingView } from "../board.ts"
import { Controls, ticketWarning } from "./actions.tsx"
import { Markdown } from "./markdown.tsx"
import { agentName, stateLabel } from "./model.ts"
import { between, ErrorMessage, heading, line, pane, secondary, stack } from "./presentation.tsx"
import { Timeline } from "./timeline.tsx"

interface AgentProps {
  readonly board: Board
  readonly focus: AgentFocus & Partial<Pick<Target, "jobId" | "projectId">>
  readonly live: AgentFeed
  readonly onReturn: () => void
}

const matchesAgent = (progress: TrackingView["progress"][number], focus: AgentProps["focus"]) =>
  progress.state === "active" &&
  progress.phase === focus.phase &&
  (focus.jobId === undefined || progress.jobId === focus.jobId) &&
  progress.agentId !== focus.chatId &&
  progress.agentId === focus.agentId

const matchesSession = (view: TrackingView, focus: AgentProps["focus"]) =>
  view.protectedSession?.chatId === focus.chatId &&
  (focus.projectId === undefined || view.projectId === focus.projectId)

const target = (view: TrackingView, focus: AgentProps["focus"]) => {
  if (!matchesSession(view, focus) || !canDelegate(view.protectedSession)) return {}
  const source = view.progress.find((entry) => entry.id === focus.ticketId)
  if (!source) return {}
  if (source.stopping === true) return { state: "Arrêt en cours" }
  const progress = agentProgress(source, focus.missionId)
  if (!progress || (focus.missionId !== undefined && progress.agentId !== focus.agentId)) return {}
  const step = progress.steps.find(
    (entry) => entry.label === focus.phase && entry.attempt === focus.attempt,
  )
  if (!step) return {}
  if (step.state !== "active") return { state: stateLabel[step.state], proof: { progress, step } }
  const ticket = view.tickets.find((entry) => entry.id === focus.ticketId)
  if (ticket && matchesAgent(progress, focus))
    return { state: "En cours", active: { ticket, progress } }
  return {}
}

const showFeed = (active: boolean, proof: boolean, live: AgentFeed) =>
  active || (proof && live.items.length > 0)

const statuses: Readonly<Record<string, string>> = {
  completed: "Terminée",
  failed: "Échec",
  inProgress: "En cours",
  running: "En cours",
  interrupted: "Interrompue",
  declined: "Refusée",
  cancelled: "Interrompue",
}

const Feed = ({ status, items }: AgentFeed) => (
  <>
    {status !== "ready" && (
      <div role="status" style={secondary}>
        {status === "loading" ? "Chargement de l’activité…" : "Activité de l’agent indisponible."}
      </div>
    )}
    {status === "ready" && items.length === 0 && (
      <div role="status" style={secondary}>
        Aucune activité pour le moment.
      </div>
    )}
    {items.map((item) =>
      item.kind === "message" ? (
        <Markdown key={item.id} text={item.text} />
      ) : (
        <div key={item.id} style={{ ...stack, gap: 5 }}>
          <div style={{ ...line, ...secondary }}>
            <Icon name="terminal" size={15} /> Commande
            {item.status !== undefined && (
              <Badge size="sm">{statuses[item.status] ?? item.status}</Badge>
            )}
          </div>
          <pre
            style={{
              margin: 0,
              padding: "8px 10px",
              background: cssVar("fill-hover"),
              borderRadius: cssVar("radius-md"),
              fontFamily: cssVar("font-mono"),
              whiteSpace: "pre-wrap",
              userSelect: "text",
            }}
          >
            <code>{item.text}</code>
          </pre>
        </div>
      ),
    )}
  </>
)

const column = {
  ...stack,
  maxWidth: 760,
  marginInline: "auto",
  padding: "12px clamp(12px,4%,32px)",
}

const AgentTitle = ({
  name,
  state,
  focus,
}: {
  name: string | null
  state: string
  focus: AgentFocus
}) => (
  <div style={{ ...stack, gap: 6 }}>
    <h2 style={{ ...heading, fontSize: cssVar("heading-sm") }}>{focus.title}</h2>
    <div style={{ ...line, ...secondary }}>
      {name !== null && name !== focus.phase && (
        <>
          <Icon name="user" size={15} /> {name}
        </>
      )}
      <span>
        {focus.phase} · Passage {focus.attempt}
      </span>
      <span role="status">
        <Badge pill>{state}</Badge>
      </span>
    </div>
  </div>
)

export const AgentView = ({ board, focus, live, onReturn }: AgentProps) => {
  const view = useReadable(board.view)
  const { active, proof, state = "Lecture seule" } = target(view, focus)
  const hasProof = proof !== undefined && proof.step.evidence !== ""
  const name = active ? agentName(active.progress) : null
  const key = JSON.stringify([
    focus.chatId,
    focus.ticketId,
    focus.missionId,
    focus.jobId,
    focus.agentId,
    focus.phase,
    focus.attempt,
  ])
  return (
    <section key={key} aria-label="Détail de l’agent" style={{ ...pane, scrollPaddingTop: 100 }}>
      <header style={{ position: "sticky", top: 0, zIndex: 1, background: cssVar("surface") }}>
        <div style={{ ...column, ...between, gap: 4 }}>
          <Button icon="arrow-left" variant="ghost" onClick={onReturn}>
            Retour à l’orchestration
          </Button>
          {active && <Controls board={board} view={view} missionId={focus.missionId} {...active} />}
        </div>
      </header>
      <div style={{ ...column, gap: 16 }}>
        <AgentTitle name={name} state={state} focus={focus} />
        {active && (
          <div style={secondary}>
            Utilisez « Préciser à l’agent » pour le guider. La saisie de Codex reste reliée au
            parent.
          </div>
        )}
        {active && <ErrorMessage error={ticketWarning(active)} />}
        {active && <ErrorMessage error={view.error} />}
        {hasProof && (
          <Timeline {...proof.progress} phase={focus.phase} detail="" steps={[proof.step]} />
        )}
        {showFeed(active !== undefined, hasProof, live) && (
          <Feed {...live} status={hasProof ? "ready" : live.status} />
        )}
      </div>
    </section>
  )
}
