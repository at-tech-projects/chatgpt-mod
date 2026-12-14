import {
  type SessionThread,
  useReadable,
  useSessionSurface,
  type WorkflowState,
  type WorkflowEvent,
  type WorkflowTask,
} from "@chatgpt-mod/sdk"
import { Badge, Button, Card, cssVar } from "@chatgpt-mod/ui"
import { useEffect } from "react"

import { currentTask, labels, type Run } from "../../src/batch/workflow.ts"
import type { Controller } from "./controller.ts"
import { Clarify, type Controls, Decision, Delegate, row } from "./forms.tsx"

const states: Record<WorkflowState["status"] | WorkflowTask["status"], string> = {
  pending: "À faire",
  running: "En cours",
  input: "En attente de réponse",
  waiting: "À valider",
  cancelled: "Arrêté",
  stopping: "Arrêt demandé",
  cancelling: "Arrêt demandé",
  paused: "En pause",
  failed: "Échec",
  completed: "Terminé",
  succeeded: "Validé",
  exhausted: "Limite atteinte",
  blocked: "Bloqué",
}

const Commands = ({ pilot, run }: Controls) => {
  const { status } = run.flow
  const pause = () => {
    pilot.perform(pilot.api.commit(run, { type: "pause" }))
  }
  const cancel = () => {
    pilot.perform(pilot.api.stop(run))
  }
  if (status === "completed" || status === "cancelled")
    return (
      <Button
        onClick={() => {
          pilot.reset(run)
        }}
      >
        Nouveau travail
      </Button>
    )
  return (
    <>
      {status === "paused" && (
        <Button
          onClick={() => {
            pilot.resume(run)
          }}
        >
          Reprendre
        </Button>
      )}
      {(status === "running" || status === "blocked") && <Button onClick={pause}>Pause</Button>}
      <Button color="danger" variant="ghost" onClick={cancel}>
        {status === "cancelling" ? "Vérifier l’arrêt" : "Arrêter"}
      </Button>
    </>
  )
}

const detail = (value: unknown) =>
  typeof value === "number" || typeof value === "string" ? value : ""

const ResultLine = ({
  event,
}: {
  readonly event: Extract<WorkflowEvent, { type: "succeed" | "fail" }>
}) => {
  const { result } = event
  if (result === null || typeof result !== "object") return null
  return (
    <>
      {event.type === "succeed" && <strong>{event.version} · </strong>}
      {"error" in result && detail(result["error"])}
      {"evidence" in result && detail(result["evidence"])}
      {"command" in result && (
        <div>
          {detail(result["command"])} · code {detail(result["exitCode"])}
        </div>
      )}
      {"answer" in result && result["answer"] !== "" && (
        <details>
          <summary>Réponse de l’enfant</summary>
          {detail(result["answer"])}
        </details>
      )}
    </>
  )
}

const Steps = ({ run }: { readonly run: Run }) => {
  const current = currentTask(run)
  return (
    <ol
      aria-label="Étapes"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(min(150px, 100%), 1fr))",
        gap: 12,
        margin: 0,
        padding: 0,
        listStyle: "none",
      }}
    >
      {run.flow.tasks.map((task, index) => {
        const selected = current?.id === task.id
        const done = task.status === "succeeded"
        const failed = task.status === "failed" || task.status === "exhausted"
        const color = failed ? "danger" : done ? "success" : selected ? "info" : "secondary"
        const line = selected || done ? cssVar("text") : cssVar("border-strong")
        return (
          <li
            key={task.id}
            aria-current={selected ? "step" : undefined}
            style={{
              borderTop: "2px solid " + line,
              paddingTop: 8,
              display: "grid",
              gap: 4,
              justifyItems: "start",
            }}
          >
            <span style={{ fontWeight: selected ? 600 : 500 }}>
              {index + 1} · {labels[task.id]}
            </span>
            <Badge color={color} size="sm">
              {selected && task.status === "pending" ? "À déléguer" : states[task.status]}
            </Badge>
          </li>
        )
      })}
    </ol>
  )
}

const Journal = ({ run }: { readonly run: Run }) => {
  if (run.flow.events.length === 0) return null
  return (
    <details>
      <summary style={{ cursor: "pointer" }}>Journal des délégations</summary>
      {run.flow.events.map((event) => {
        if (!("taskId" in event)) return null
        return (
          <div key={event.id} style={{ whiteSpace: "pre-wrap", marginBlock: 6 }}>
            <strong>{labels[event.taskId]} · </strong>
            {event.type === "start" && "Attribué à " + event.assignee}
            {event.type === "prove" &&
              (event.gate === "approval"
                ? "Version approuvée · " + event.version
                : "Tour " + event.evidence)}
            {event.type === "correct" && "Correction demandée · " + event.reason}
            {(event.type === "succeed" || event.type === "fail") && <ResultLine event={event} />}
            {event.type === "stopped" && "Arrêt confirmé"}
          </div>
        )
      })}
    </details>
  )
}

type ProgressProps = Controls & { readonly agents: readonly SessionThread[] }
const Progress = ({ pilot, run, agents }: ProgressProps) => {
  const task = currentTask(run)
  if (task === undefined) return null
  return (
    <>
      {task.id === "dev" && task.status === "pending" && (
        <span>Le développement demande un commit sur une branche locale dédiée.</span>
      )}
      {task.status === "pending" && (
        <Delegate key={task.id} pilot={pilot} run={run} task={task} agents={agents} />
      )}
      {["waiting", "failed"].includes(task.status) && run.flow.status !== "paused" && (
        <Decision key={task.id} pilot={pilot} run={run} task={task} />
      )}
      {task.status === "running" && (
        <Clarify key={task.attempt} pilot={pilot} run={run} task={task} />
      )}
      {task.status === "stopping" && (
        <span role="status">Arrêt de {task.assignee} à confirmer.</span>
      )}
    </>
  )
}

const Toolbar = ({ pilot }: { readonly pilot: Controller }) => {
  const { disable } = useSessionSurface("agent")
  const { run, busy } = useReadable(pilot.view)
  const canLeave =
    run === undefined ||
    run.objective === "" ||
    ["completed", "cancelled", "paused"].includes(run.flow.status)

  return (
    <div style={{ ...row, maxWidth: "60%", justifyContent: "flex-end" }}>
      <Button size="sm" loading={busy} onClick={pilot.refresh}>
        Actualiser
      </Button>
      <Button
        size="sm"
        color="primary"
        variant="ghost"
        disabled={busy || !canLeave}
        title={canLeave ? "" : "Mettez en pause ou arrêtez le travail"}
        onClick={() => {
          void disable()
        }}
      >
        Classique
      </Button>
    </div>
  )
}

export const Panel = ({ pilot }: { readonly pilot: Controller }) => {
  const { run, children, busy, error } = useReadable(pilot.view)
  useEffect(() => {
    pilot.refresh()
  }, [pilot])
  return (
    <div style={{ maxHeight: "55vh", overflow: "auto", overflowWrap: "anywhere", width: "100%" }}>
      <Card
        variant="flat"
        title="Orchestrator"
        description={
          run === undefined || run.objective === "" ? "Suivi local des sous-agents" : run.objective
        }
        actions={<Toolbar pilot={pilot} />}
      >
        <fieldset
          disabled={busy}
          style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "grid", gap: 10 }}
        >
          {run !== undefined && run.objective !== "" && (
            <div style={row}>
              <Badge>{states[run.flow.status]}</Badge>
              <Commands pilot={pilot} run={run} />
            </div>
          )}
          {error !== "" && <div role="alert">{error}</div>}
          {run !== undefined && (
            <>
              <Steps run={run} />
              <Journal run={run} />
              <Progress pilot={pilot} run={run} agents={children} />
            </>
          )}
        </fieldset>
      </Card>
    </div>
  )
}
