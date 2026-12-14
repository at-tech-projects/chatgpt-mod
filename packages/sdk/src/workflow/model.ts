import { type Result, Schema } from "effect"

const key = Schema.NonEmptyString.check(Schema.isTrimmed())
const list = Schema.optionalKey(Schema.Array(key).check(Schema.isUnique()))

export const WorkflowDefinition = Schema.Struct({
  runId: key,
  tasks: Schema.Array(
    Schema.Struct({
      id: key,
      dependsOn: list,
      gates: list,
      maxCorrections: Schema.optionalKey(Schema.Natural),
    }),
  ).check(Schema.isNonEmpty()),
})
export type WorkflowDefinition = typeof WorkflowDefinition.Type

const envelope = { id: key, runId: key, revision: Schema.Natural }
const target = { ...envelope, taskId: key }
const attempt = { ...target, attempt: Schema.Int.check(Schema.isGreaterThan(0)) }
const assignment = { ...attempt, assignee: key }
// Callers may submit an unknown payload, but only JSON can enter the journal.
const questionResult: Schema.Codec<Schema.Json, unknown> = Schema.Json

export const WorkflowEvent = Schema.Union([
  Schema.Struct({ ...envelope, type: Schema.Literals(["pause", "resume", "cancel"]) }),
  Schema.Struct({ ...target, type: Schema.Literal("start"), assignee: key }),
  Schema.Struct({
    ...assignment,
    type: Schema.Literal("succeed"),
    version: key,
    result: Schema.Json,
  }),
  Schema.Struct({ ...assignment, type: Schema.Literal("fail"), result: Schema.Json }),
  Schema.Struct({ ...assignment, type: Schema.Literal("ask"), result: questionResult }),
  Schema.Struct({
    ...assignment,
    type: Schema.Literal("answer"),
    answer: Schema.String.check(Schema.isPattern(/\S/u)),
  }),
  Schema.Struct({ ...assignment, type: Schema.Literal("stopped") }),
  Schema.Struct({
    ...attempt,
    type: Schema.Literal("prove"),
    version: key,
    gate: key,
    by: key,
    evidence: key,
  }),
  Schema.Struct({ ...target, type: Schema.Literal("invalidate"), proofId: key, reason: key }),
  Schema.Struct({ ...attempt, type: Schema.Literal("correct"), reason: key }),
])
export type WorkflowEvent = typeof WorkflowEvent.Encoded

/** The current attempt. Earlier results and revoked proofs remain in the event log. */
export interface WorkflowTask {
  readonly id: string
  readonly dependsOn: readonly string[]
  readonly gates: readonly string[]
  readonly maxCorrections: number
  /** Starts at zero. Each new assignment consumes one attempt, even after invalidation. */
  readonly attempt: number
  /** Accepted answers. Absent until the first one. Each offsets one start for maxCorrections. */
  readonly clarifications?: number
  readonly status:
    | "pending"
    | "running"
    | "input"
    | "waiting"
    | "succeeded"
    | "failed"
    | "exhausted"
    | "stopping"
    | "cancelled"
  readonly assignee: string | null
  readonly result: Schema.Json
  readonly version: string | null
  readonly proofs: readonly Extract<WorkflowEvent, { type: "prove" }>[]
}

export interface WorkflowState {
  readonly runId: string
  readonly revision: number
  readonly status: "running" | "paused" | "blocked" | "completed" | "cancelling" | "cancelled"
  readonly tasks: readonly WorkflowTask[]
  readonly events: readonly (typeof WorkflowEvent.Type)[]
}

export class WorkflowError extends Schema.TaggedError<
  WorkflowError,
  { readonly brand: unique symbol }
>()("WorkflowError", {
  revision: Schema.Natural,
  code: Schema.Literals([
    "InvalidDefinition",
    "InvalidEvent",
    "WrongRun",
    "DuplicateEvent",
    "StaleRevision",
    "UnknownTask",
    "InvalidTransition",
    "StaleAttempt",
    "WrongAssignee",
    "StaleVersion",
    "InvalidProof",
    "CorrectionLimit",
  ]),
}) {}

export type WorkflowResult = Result.Result<WorkflowState, WorkflowError>
