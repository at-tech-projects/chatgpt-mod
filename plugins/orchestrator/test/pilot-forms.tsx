import type { SessionThread, WorkflowTask } from "@chatgpt-mod/sdk"
import { Button, Select, TextArea } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useState } from "react"

import { correctionTarget, eligible, labels, refused, type Run } from "../src/batch/workflow.ts"
import { type Controller, explain } from "./pilot-controller.ts"

export const row = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 } as const

export interface Controls {
  readonly pilot: Controller
  readonly run: Run
}

interface Step extends Controls {
  readonly task: WorkflowTask
}

const Goal = ({
  pilot,
  objective,
  setObjective,
}: {
  readonly pilot: Controller
  readonly objective: string
  readonly setObjective: (value: string) => void
}) => {
  const [error, setError] = useState("")
  const importGoal = () => {
    pilot.launch(
      Effect.gen(function* () {
        const result = yield* Effect.result(pilot.api.goal)
        if (result._tag === "Failure") setError(explain(result.failure))
        else {
          setObjective(result.success)
          setError("")
        }
      }),
    )
  }
  return (
    <>
      <TextArea label="Objectif" rows={2} value={objective} onChange={setObjective} />
      <div>
        <Button variant="ghost" color="primary" size="sm" onClick={importGoal}>
          Importer l’objectif du chat
        </Button>
      </div>
      {error !== "" && <div role="alert">{error}</div>}
    </>
  )
}

const agentOption = (agent: SessionThread) => ({
  value: agent.id,
  label:
    (agent.agentNickname ?? agent.name ?? agent.id) +
    (agent.status.type === "notLoaded" ? " · à recharger" : ""),
  description: agent.id,
})

const ReloadAgent = ({ pilot, run, id }: Controls & { readonly id: string }) => {
  const reload = () => {
    pilot.perform(pilot.api.reloadAgent(run, id))
  }
  return <Button onClick={reload}>Recharger le sous-agent</Button>
}

export const Delegate = ({
  pilot,
  run,
  task,
  agents,
}: Step & { readonly agents: readonly SessionThread[] }) => {
  const [objective, setObjective] = useState(run.objective)
  const [id, setId] = useState("")
  const choices = agents.filter((agent) => eligible(run, task, agent.id))
  const selected = choices.find((agent) => agent.id === id)
  const submit = () => {
    pilot.perform(pilot.api.dispatch({ ...run, objective: objective.trim() }, id), id)
  }
  return (
    <>
      {run.objective === "" && (
        <Goal pilot={pilot} objective={objective} setObjective={setObjective} />
      )}
      {choices.length === 0 ? (
        <div role="status">
          Aucun sous-agent disponible pour cette tâche. Vérifiez qu’un sous-agent de ce chat est
          libre et peut recevoir des messages, puis actualisez.
        </div>
      ) : (
        <div style={row}>
          <Select
            label="Sous-agent"
            placeholder="Choisir un sous-agent"
            options={choices.map(agentOption)}
            value={id}
            onChange={setId}
          />
          {selected?.status.type === "notLoaded" ? (
            <ReloadAgent pilot={pilot} run={run} id={selected.id} />
          ) : (
            <Button
              variant="solid"
              color="primary"
              onClick={submit}
              disabled={objective.trim() === "" || selected === undefined}
            >
              Déléguer · {labels[task.id]}
            </Button>
          )}
        </div>
      )}
    </>
  )
}

export const Clarify = ({ pilot, run, task }: Step) => {
  const [text, setText] = useState("")
  const [sent, setSent] = useState(false)
  const send = () => {
    pilot.perform(
      pilot.api.steer(run, text.trim()).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            setText("")
            setSent(true)
          }),
        ),
      ),
    )
  }
  return (
    <>
      <span role="status">
        {sent ? "Précision envoyée. " : ""}En attente du tour de {task.assignee}.
      </span>
      {run.flow.status === "running" && (
        <>
          <TextArea
            label={"Précision pour " + task.assignee}
            rows={2}
            value={text}
            onChange={(value) => {
              setSent(false)
              setText(value)
            }}
          />
          <div>
            <Button color="primary" variant="outline" onClick={send} disabled={!text.trim()}>
              Envoyer la précision
            </Button>
          </div>
        </>
      )}
    </>
  )
}

const Approval = ({ pilot, run, task }: Step) => {
  const approve = () => {
    if (task.version === null) return
    pilot.perform(
      pilot.api.commit(run, {
        type: "prove",
        taskId: task.id,
        attempt: task.attempt,
        version: task.version,
        gate: "approval",
        by: "user",
        evidence: "approval/" + task.version,
      }),
    )
  }

  return (
    <div>
      <Button color="primary" variant="solid" onClick={approve}>
        Valider la spécification {task.version}
      </Button>
    </div>
  )
}

export const Decision = ({ pilot, run, task }: Step) => {
  const [reason, setReason] = useState("")
  const target = correctionTarget(run, task)

  const correct = () => {
    if (target === undefined) return
    pilot.perform(
      pilot.api.commit(run, {
        type: "correct",
        taskId: target.id,
        attempt: target.attempt,
        reason: refused(task) ? "Réattribution après refus de l’envoi" : reason.trim(),
      }),
    )
  }
  if (refused(task) && task.attempt <= task.maxCorrections)
    return (
      <>
        <span role="alert">{summary(task)}</span>
        <Button onClick={correct}>Réattribuer</Button>
      </>
    )
  return (
    <>
      <div style={{ whiteSpace: "pre-wrap" }}>{summary(task)}</div>

      {task.status === "waiting" && <Approval pilot={pilot} run={run} task={task} />}
      {target !== undefined &&
      target.attempt <= target.maxCorrections &&
      task.attempt <= task.maxCorrections ? (
        <>
          <TextArea label="Correction demandée" rows={2} value={reason} onChange={setReason} />
          <div>
            <Button onClick={correct} disabled={reason.trim() === ""}>
              Corriger · {labels[target.id]}
            </Button>
          </div>
        </>
      ) : (
        <span>Limite de corrections atteinte.</span>
      )}
    </>
  )
}

const summary = (task: WorkflowTask) => {
  const value = task.result
  if (value === null || typeof value !== "object") return ""
  if ("error" in value && typeof value["error"] === "string") return value["error"]
  return "evidence" in value && typeof value["evidence"] === "string" ? value["evidence"] : ""
}
