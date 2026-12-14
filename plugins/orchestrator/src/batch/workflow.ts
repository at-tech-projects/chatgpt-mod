import {
  assignedTasks,
  readyTasks,
  replayWorkflow,
  transitionWorkflow,
  WorkflowEvent,
  type WorkflowState,
  type WorkflowTask,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

export const specialists = [
  {
    id: "scope",
    label: "Périmètre",
    brief: "Analyse le besoin, le modèle de données et les cas limites.",
  },
  {
    id: "quality",
    label: "Validation",
    brief: "Définis les critères d’acceptation, les tests et les risques de régression.",
  },
  {
    id: "design",
    label: "Expérience",
    brief: "Étudie les parcours utilisateur, les interactions et l’accessibilité.",
  },
  {
    id: "risks",
    label: "Risques",
    brief: "Examine les erreurs, les limites de sécurité et les scénarios de reprise.",
  },
]
export const isMission = (id: string) => specialists.some((item) => item.id === id)

export const requiresReadOnly = (task: WorkflowTask) =>
  isMission(task.id) || (task.id === "spec" && task.dependsOn.length > 0)

export const labels: Readonly<Record<string, string>> = {
  ...Object.fromEntries(specialists.map(({ id, label }) => [id, label])),
  spec: "Spécification",
  dev: "Développement",
  tests: "Tests",
  review: "Revue",
}

const tasks = (count: number) => {
  const members = specialists.slice(0, count).map(({ id }) => ({ id, maxCorrections: 3 }))
  return [
    ...members,
    { id: "spec", dependsOn: members.map(({ id }) => id), gates: ["approval"], maxCorrections: 3 },
    { id: "dev", dependsOn: ["spec"], gates: ["artifact"], maxCorrections: 3 },
    { id: "tests", dependsOn: ["dev"], gates: ["artifact"], maxCorrections: 3 },
    { id: "review", dependsOn: ["tests"], gates: ["artifact"], maxCorrections: 3 },
  ]
}

export const SpecialistCount = Schema.Literals([0, 2, 3, 4])
const Exchange = Schema.Struct({
  id: Schema.NonEmptyString,
  jobId: Schema.NonEmptyString,
  agentId: Schema.NonEmptyString,
  prompt: Schema.NonEmptyString,
  reply: Schema.optionalKey(Schema.String),
})
export type Exchange = typeof Exchange.Type
const Approval = Schema.Literals(["review", "manual", "automatic"])
const Integration = Schema.Struct({ branch: Schema.NonEmptyString, head: Schema.NonEmptyString })
type Integration = typeof Integration.Type
// Uncommitted changes of an attempt, saved by the host on a dedicated ref before release.
const Shelf = Schema.Struct({
  taskId: Schema.NonEmptyString,
  attempt: Schema.Int,
  revision: Schema.NonEmptyString,
  base: Schema.NonEmptyString,
  ref: Schema.NonEmptyString,
  paths: Schema.Array(Schema.String),
  total: Schema.Int,
})
type Shelf = typeof Shelf.Type
export const overBudget = (task: WorkflowTask) =>
  task.attempt - (task.clarifications ?? 0) > task.maxCorrections
export const Entry = Schema.Struct({
  runId: Schema.NonEmptyString,
  structured: Schema.optionalKey(Schema.Boolean),
  approval: Schema.optionalKey(Approval),
  exchanges: Schema.optionalKey(Schema.Array(Exchange)),
  specialists: Schema.optionalKey(SpecialistCount),
  base: Schema.optionalKey(Schema.NonEmptyString),
  integrated: Schema.optionalKey(Integration),
  shelved: Schema.optionalKey(Shelf),
  objective: Schema.NonEmptyString,
  events: Schema.Array(WorkflowEvent),
})
export interface Run {
  readonly structured?: boolean
  readonly approval?: typeof Approval.Type
  readonly exchanges?: readonly Exchange[]
  readonly specialists?: typeof SpecialistCount.Type
  readonly base?: string
  readonly integrated?: Integration
  readonly shelved?: Shelf
  readonly revision: number
  readonly history: readonly (typeof Entry.Type)[]
  readonly objective: string
  readonly flow: WorkflowState
}

const policies = (current?: typeof Entry.Type) => ({
  ...(current?.structured !== undefined && { structured: current.structured }),
  ...(current?.approval && { approval: current.approval }),
  ...(current?.exchanges && { exchanges: current.exchanges }),
  ...(current?.base !== undefined && { base: current.base }),
})
const notes = (current?: typeof Entry.Type) => ({
  ...(current?.integrated !== undefined && { integrated: current.integrated }),
  ...(current?.shelved !== undefined && { shelved: current.shelved }),
})
export const restore = (revision: number, history: Run["history"], current?: typeof Entry.Type) =>
  Effect.gen(function* () {
    const runId = current?.runId ?? String(revision + 1)
    const count = current?.specialists ?? 0
    const flow = yield* Effect.fromResult(
      replayWorkflow({ runId, tasks: tasks(count) }, current?.events ?? []),
    )
    return {
      revision,
      history,
      ...policies(current),
      ...notes(current),
      objective: current?.objective ?? "",
      flow,
      ...(count > 0 && { specialists: count }),
    } satisfies Run
  })

export const entry = ({
  objective,
  flow,
  specialists: count,
  base,
  integrated,
  shelved,
  approval,
  structured,
  exchanges,
}: Run) => ({
  ...(approval && { approval }),
  ...(structured !== undefined && { structured }),
  ...(exchanges && { exchanges }),
  ...(count !== undefined && count > 0 && { specialists: count }),
  ...(base !== undefined && { base }),
  ...(integrated !== undefined && { integrated }),
  ...(shelved !== undefined && { shelved }),
  objective,
  runId: flow.runId,
  events: flow.events,
})

type Body<E> = E extends WorkflowEvent ? Omit<E, "runId" | "id" | "revision"> : never
export type Action = Body<WorkflowEvent>

export const advance = (run: Run, actions: readonly Action[]) =>
  Effect.gen(function* () {
    let flow = run.flow
    for (const action of actions) {
      const { revision, runId } = flow
      flow = yield* Effect.fromResult(
        transitionWorkflow(flow, {
          ...action,
          id: String(revision),
          runId,
          revision,
        }),
      )
    }
    return { ...run, flow }
  })

export const active = (run: Run) => assignedTasks(run.flow)[0]

export const steeringTarget = (run: Run, missionId?: string) =>
  assignedTasks(run.flow).find((task) =>
    missionId === undefined ? !isMission(task.id) : task.id === missionId && isMission(task.id),
  )

export const treeKey = (run: Run, taskId: string) =>
  isMission(taskId) ? run.flow.runId + "/" + taskId : run.flow.runId

export const currentTask = (run: Run) => {
  return run.flow.status === "cancelled"
    ? undefined
    : (run.flow.tasks.find((task) => task.status === "input") ??
        run.flow.tasks.find((task) => ["waiting", "failed", "exhausted"].includes(task.status)) ??
        active(run) ??
        readyTasks(run.flow)[0])
}

export const jobId = (run: Run, task: WorkflowTask, attempt = task.attempt) =>
  [run.flow.runId, task.id, attempt].join("/")

export const development = (run: Run) => run.flow.tasks.find((task) => task.id === "dev")

/** Saved changes of a development attempt that no later development has committed yet. */
export const pendingShelf = (run: Run, task: Pick<WorkflowTask, "id">) => {
  const shelf = run.shelved
  if (task.id !== "dev" || shelf?.taskId !== "dev") return
  const committed = run.flow.events.some(
    (event) => event.type === "succeed" && event.taskId === "dev" && event.attempt >= shelf.attempt,
  )
  return committed ? undefined : shelf
}

const fullRevision = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u

/** The revision approved by the review of a completed run, when it is a full Git identifier. */
export const reviewedRevision = (run: Run) => {
  const review = run.flow.tasks.find((task) => task.id === "review")
  const version = review?.status === "succeeded" ? review.version : null
  return run.flow.status === "completed" && version !== null && fullRevision.test(version)
    ? version
    : undefined
}

export const refused = ({ result }: WorkflowTask) =>
  result !== null && typeof result === "object" && "refused" in result && result["refused"] === true

export const correctionTarget = (run: Run, task: WorkflowTask) =>
  !refused(task) && (task.id === "tests" || task.id === "review") ? development(run) : task

export const eligible = (run: Run, task: WorkflowTask, id: string) =>
  (task.id !== "tests" && task.id !== "review") || development(run)?.assignee !== id
