import { useReadable } from "@chatgpt-mod/sdk"
import { Badge, Button, cssVar, Icon } from "@chatgpt-mod/ui"

import type { AgentFeed } from "../../agent/focus.ts"
import { focusedAttempt, type Target } from "../../agent/target.ts"
import { Markdown } from "../markdown.tsx"
import { agentName, type BoardProps, type PanelProps, stateLabel } from "../model.ts"
import { between, ErrorMessage, heading, line, pane, secondary, stack } from "../presentation.tsx"
import { Controls, TicketSaves, ticketWarning } from "./actions.tsx"
import { QuestionPanel } from "./question-panel.tsx"
import { Timeline } from "./timeline.tsx"

interface AgentProps extends BoardProps {
  readonly focus: Target
  readonly live: AgentFeed
  readonly onReturn: () => void
}

const attemptState = ({
  active,
  proof,
  stopping,
  pending,
  acknowledged,
}: ReturnType<typeof focusedAttempt>) => {
  if (acknowledged) return "Réponse enregistrée"
  if (pending) return "Question en attente"
  if (active) return "En cours"
  if (proof) return stateLabel[proof.step.state]
  return stopping === true ? "Arrêt en cours" : "Lecture seule"
}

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
  focus: Target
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

const Activity = ({
  attemptView,
  live,
  focus,
}: Pick<AgentProps, "live" | "focus"> & { attemptView: ReturnType<typeof focusedAttempt> }) => {
  const { active, proof } = attemptView
  if (active) return <Feed {...live} />
  if (!proof || proof.step.evidence === "") return null
  return (
    <>
      <Timeline {...proof.progress} phase={focus.phase} detail="" steps={[proof.step]} />
      {live.items.length > 0 && <Feed {...live} status="ready" />}
    </>
  )
}

type Active = NonNullable<ReturnType<typeof focusedAttempt>["active"]>

// Saves sit in the flow. The sticky header keeps only the actions.
const ActiveNotes = ({ board, view, active }: PanelProps & { active: Active }) => (
  <>
    <div style={secondary}>
      Utilisez « Préciser à l’agent » pour le guider. La saisie de Codex reste reliée au parent.
    </div>
    <ErrorMessage error={ticketWarning(active)} />
    <TicketSaves board={board} view={view} {...active} />
  </>
)

export const AgentView = ({ board, focus, live, onReturn }: AgentProps) => {
  const view = useReadable(board.view)
  const attemptView = focusedAttempt(view, focus)
  const { active, pending } = attemptView
  const { chatId, ticketId, missionId, jobId, agentId, phase, attempt } = focus
  const key = JSON.stringify([chatId, ticketId, missionId, jobId, agentId, phase, attempt])
  const name = active ? agentName(active.progress) : null
  return (
    <section key={key} aria-label="Détail de l’agent" style={{ ...pane, scrollPaddingTop: 100 }}>
      <header style={{ position: "sticky", top: 0, zIndex: 1, background: cssVar("surface") }}>
        <div style={{ ...column, ...between, gap: 4 }}>
          <Button icon="arrow-left" variant="ghost" onClick={onReturn}>
            Retour à l’orchestration
          </Button>
          {active && (
            <Controls
              board={board}
              view={view}
              missionId={focus.missionId}
              {...active}
              saves={false}
            />
          )}
        </div>
      </header>
      <div style={{ ...column, gap: 16 }}>
        <AgentTitle name={name} state={attemptState(attemptView)} focus={focus} />
        {active && <ActiveNotes board={board} view={view} active={active} />}
        {(active ?? pending) && <ErrorMessage error={view.error} />}
        {attemptView.acknowledged && (
          <div style={stack}>
            <strong>Décision transmise à la mission</strong>
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {attemptView.acknowledged.answer}
            </div>
            <span style={secondary}>
              Ce passage est clos. Retrouvez la suite dans le suivi du ticket.
            </span>
            <Button onClick={onReturn}>Voir la suite dans Suivi</Button>
          </div>
        )}
        {pending && <QuestionPanel board={board} view={view} {...pending} inAgent />}
        <Activity attemptView={attemptView} live={live} focus={focus} />
      </div>
    </section>
  )
}
