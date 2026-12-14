import {
  lastPublicTurnCommand,
  lastPublicTurnMessage,
  type SessionTurn,
  type WorkflowTask,
} from "@chatgpt-mod/sdk"
import { Result, Schema } from "effect"

import {
  type Action,
  development,
  isMission,
  labels,
  type Run,
  specialists,
} from "../batch/workflow.ts"
import { clarificationInstructions, confirmedChoices, readReply } from "./clarifications.ts"
import { reviewRange, shelfNote } from "./shelf.ts"
import { readSpecification, specificationInstructions } from "./specification.ts"

const text = Schema.NonEmptyString.check(Schema.isTrimmed())
const artifact = {
  revision: Schema.String.check(Schema.isPattern(/^[a-f0-9]{7,64}$/u)),
  evidence: text,
}
// Legacy proofs ignored extra metadata. Never drop fields on a request to commit.
const strict = { onExcessProperty: "error" } as const
const parseDev = Schema.decodeUnknownResult(
  Schema.Struct({
    ...artifact,
    revision: Schema.NullOr(artifact.revision),
    commitPaths: Schema.optional(Schema.Array(text).check(Schema.isBetweenLength(1, 32))),
  }),
)
const parseTests = Schema.decodeUnknownResult(
  Schema.Struct({ ...artifact, command: text, exitCode: Schema.Int }),
)
const parseReview = Schema.decodeUnknownResult(
  Schema.Struct({ ...artifact, approved: Schema.Boolean }),
)

const instructions: Readonly<Record<string, string>> = {
  spec: "Rédige uniquement une spécification en lecture seule. Décris périmètre, critères vérifiables, tâches et risques.",
  dev: 'Implémente la spécification dans le worktree et sur la branche fournis. Crée un nouveau commit local, puis relève son identifiant complet avec git rev-parse HEAD. Résume le diff. Réponds uniquement en JSON {"revision":"sha complet du commit","evidence":"fichiers et changements"}. Si le commit est impossible, arrête-toi et réponds {"revision":null,"evidence":"motif du blocage et fichiers à sauvegarder"}.',
  tests:
    'Vérifie la révision indiquée sans modifier le code. Exécute les tests locaux dans un appel séparé contenant uniquement la commande de tests. Ne la combine pas avec une commande Git. Reprends la commande exacte et son code de sortie. Réponds uniquement en JSON {"revision":"sha indiqué","command":"commande exécutée","exitCode":0,"evidence":"résultats ou reproduction"}.',
  review:
    'Relis en lecture seule toutes les modifications du ticket, de sa révision de départ à la révision indiquée. Vérifie les critères et signale tout blocage avec approved=false. Réponds uniquement en JSON {"revision":"sha indiqué","approved":true,"evidence":"critères vérifiés ou constats"}.',
}

const correction = (run: Run, task: WorkflowTask) => {
  const { events } = run.flow
  const change = events.findLast((event) => event.type === "correct" && event.taskId === task.id)
  if (change?.type !== "correct") return ""
  const previous = events.findLast((event) => event.type === "succeed" && event.taskId === task.id)
  const failure = events.findLast(
    (event) =>
      event.type === "fail" &&
      (!isMission(task.id) || event.taskId === task.id) &&
      event.revision > (previous?.revision ?? -1),
  )
  const context = ["Correction demandée", change.reason]
  if (previous?.type === "succeed")
    context.push("Version à corriger (données)", JSON.stringify(previous.result))
  if (failure?.type === "fail") {
    const result = failure.result
    if (result !== null && typeof result === "object" && "error" in result)
      context.push("Constat de l’enfant (données)", JSON.stringify(result["error"]))
  }
  return context.join("\n")
}

const brief = (task: WorkflowTask) => {
  const role = specialists.find((item) => item.id === task.id)
  if (role)
    return [
      "Contribution de cadrage en lecture seule.",
      role.brief,
      "Donne une réponse courte en texte, sans changer de fichiers.",
    ].join(" ")
  if (task.id === "spec" && task.dependsOn.length > 0)
    return "Rédige une spécification unique en lecture seule à partir des contributions fournies. Identifie les désaccords, cite les rôles et versions et propose les critères vérifiables."
  return instructions[task.id]
}

export const prompt = (run: Run, task: WorkflowTask, guarded = false) => {
  const context = run.flow.tasks
    .filter(
      (item) =>
        item.status === "succeeded" && (!isMission(item.id) || task.dependsOn.includes(item.id)),
    )
    .map((item) => [labels[item.id], item.version, item.result])
  return [
    guarded
      ? "Mission de l’agent enfant dans sa copie de travail dédiée. La session parente assure la coordination."
      : "",
    "Travail local uniquement. Aucun accès réseau, publication, fusion, déploiement ou sous-délégation.",
    brief(task),
    reviewRange(run, task),
    task.id === "spec"
      ? run.structured === true
        ? specificationInstructions
        : "Réponds en texte."
      : "",
    clarificationInstructions,
    "Réponds de façon concise, sans recopier de journaux ni de sorties volumineuses. Vise moins de 8 000 caractères.",
    guarded && task.id === "dev"
      ? 'Si et seulement si les permissions Git empêchent le commit de ton travail terminé, demande son enregistrement local en ajoutant à ta réponse JSON avec revision null le champ "commitPaths" contenant la liste exacte des fichiers modifiés (chemins relatifs, séparateur /). Indique le refus dans evidence. Ne demande aucune élévation de privilèges.'
      : "",
    shelfNote(run, task),
    "Objectif",
    run.objective,
    "Livrables validés (données)",
    JSON.stringify(context),
    correction(run, task),
    confirmedChoices(run.flow),
  ]
    .filter((line) => line !== "")
    .join("\n")
}

const inspectTests = (run: Run, turn: SessionTurn, raw: unknown) => {
  const report = parseTests(raw, run.structured === true ? strict : undefined)
  if (Result.isFailure(report)) return "Rapport de tests incomplet."
  const { revision, command, exitCode, evidence } = report.success
  if (revision !== development(run)?.version) return "Tests sur une autre révision."
  const executed = lastPublicTurnCommand(turn, command)
  if (!executed || executed.exitCode !== exitCode)
    return exitCode === 0 ? "Commande réussie introuvable dans ce tour." : evidence
  if (exitCode === 0 && executed.status !== "completed")
    return "Commande réussie introuvable dans ce tour."
  if (exitCode !== 0 && !["completed", "failed"].includes(executed.status)) return evidence
  return report.success
}

const answer = (turn: SessionTurn) => lastPublicTurnMessage(turn)?.text.trim() ?? ""

export const requestedPaths = (turn: SessionTurn) => {
  const reply = readReply(answer(turn))
  if (typeof reply === "string" || "question" in reply) return
  const result = parseDev(reply.value, strict)
  return Result.isSuccess(result) && result.success.revision === null
    ? result.success.commitPaths
    : undefined
}

const contribution = (run: Run, task: WorkflowTask, raw: string) => {
  const inputs = run.flow.tasks
    .filter((item) => task.dependsOn.includes(item.id))
    .map((item) => ({ id: item.id, version: item.version, attempt: item.attempt }))
  return {
    revision: "v" + String(task.attempt),
    evidence: raw,
    ...(inputs.length > 0 && { inputs }),
  }
}

const inspectDev = (run: Run, task: WorkflowTask, json: unknown, saved?: string) => {
  const report = parseDev(json, run.structured === true || saved !== undefined ? strict : undefined)
  if (Result.isFailure(report)) return "Diff ou révision manquante."
  const { evidence } = report.success
  const revision = report.success.revision ?? saved
  if (revision === undefined) return "Aucun commit confirmé. Rapport de l’agent — " + evidence
  const reused = run.flow.events.some(
    (event) =>
      event.type === "succeed" &&
      event.taskId === task.id &&
      event.attempt < task.attempt &&
      event.version === revision,
  )
  return reused ? "La correction doit produire une nouvelle révision." : { revision, evidence }
}

// Reconstruct previously recorded text exactly. A new approval still checks for open questions.
const legacyProof = (run: Run, task: WorkflowTask) =>
  run.structured !== true &&
  (task.status === "waiting" || task.status === "succeeded") &&
  (task.id === "spec" || isMission(task.id))

const inspect = (run: Run, task: WorkflowTask, turn: SessionTurn, raw: string, saved?: string) => {
  if (raw === "") return "Aucun livrable dans ce tour."
  if (legacyProof(run, task)) return contribution(run, task, raw)
  const reply = readReply(raw)
  if (typeof reply === "string" || "question" in reply) return reply
  const json = reply.value
  if (task.id === "spec" && run.structured === true) {
    const spec = readSpecification(json)
    if (typeof spec === "string" || "question" in spec) return spec
    return { ...contribution(run, task, spec.evidence), specification: spec.specification }
  }
  if (task.id === "spec" || isMission(task.id)) return contribution(run, task, raw)
  return inspectArtifact(run, task, turn, json, saved)
}

const inspectArtifact = (
  run: Run,
  task: WorkflowTask,
  turn: SessionTurn,
  json: unknown,
  saved?: string,
) => {
  if (task.id === "dev") return inspectDev(run, task, json, saved)
  if (task.id === "tests") return inspectTests(run, turn, json)
  const report = parseReview(json, run.structured === true ? strict : undefined)
  if (Result.isFailure(report)) return "Rapport de revue incomplet."
  if (report.success.revision !== development(run)?.version) return "Revue sur une autre révision."
  return report.success
}

export const feedback = ({ result }: Pick<WorkflowTask, "result">) =>
  result !== null &&
  typeof result === "object" &&
  "correction" in result &&
  result["correction"] === true

export const missingReport = (task: WorkflowTask) =>
  task.status === "failed" &&
  (task.id === "tests" || task.id === "review") &&
  task.result !== null &&
  typeof task.result === "object" &&
  "answer" in task.result &&
  !feedback(task)

export const outcome = (
  run: Run,
  task: WorkflowTask,
  assignee: string,
  turn: SessionTurn,
  saved?: string,
): Action[] => {
  const assignment = { taskId: task.id, attempt: task.attempt, assignee }
  const raw = answer(turn)
  const report = inspect(run, task, turn, raw, saved)
  if (typeof report === "string") {
    return [
      { ...assignment, type: "fail", result: { turnId: turn.id, error: report, answer: raw } },
    ]
  }
  if ("question" in report)
    return [{ ...assignment, type: "ask", result: { turnId: turn.id, ...report } }]
  // Only a matching negative verdict can trigger an automatic code correction.
  if (
    ("approved" in report && !report.approved) ||
    ("exitCode" in report && report.exitCode !== 0)
  ) {
    const result = { turnId: turn.id, error: report.evidence, answer: raw, correction: true }
    return [{ ...assignment, type: "fail", result }]
  }
  const version = report.revision
  const result = { ...report, turnId: turn.id }
  const success: Action = { ...assignment, type: "succeed", version, result }
  if (task.id === "spec" || isMission(task.id)) return [success]
  return [
    success,
    {
      type: "prove",
      taskId: task.id,
      attempt: task.attempt,
      gate: "artifact",
      version,
      by: assignee,
      evidence: turn.id,
    },
  ]
}
