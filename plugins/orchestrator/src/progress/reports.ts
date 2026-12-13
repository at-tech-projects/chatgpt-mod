import type { SessionTurn, WorkflowTask } from "@chatgpt-mod/sdk"
import { Result, Schema } from "effect"

import {
  type Action,
  development,
  isMission,
  labels,
  type Run,
  specialists,
} from "../batch/workflow.ts"

const text = Schema.NonEmptyString.check(Schema.isTrimmed())
const artifact = {
  revision: Schema.String.check(Schema.isPattern(/^[a-f0-9]{7,64}$/u)),
  evidence: text,
}
const parseDev = Schema.decodeUnknownResult(
  Schema.fromJsonString(
    Schema.Struct({
      ...artifact,
      revision: Schema.NullOr(artifact.revision),
      commitPaths: Schema.optional(Schema.Array(text).check(Schema.isBetweenLength(1, 32))),
    }),
  ),
)
const parseTests = Schema.decodeUnknownResult(
  Schema.fromJsonString(Schema.Struct({ ...artifact, command: text, exitCode: Schema.Int })),
)
const parseReview = Schema.decodeUnknownResult(
  Schema.fromJsonString(Schema.Struct({ ...artifact, approved: Schema.Boolean })),
)

const instructions: Readonly<Record<string, string>> = {
  spec: "Rédige uniquement une spécification en lecture seule. Décris périmètre, critères vérifiables, tâches et risques. Réponds en texte.",
  dev: 'Implémente la spécification dans le worktree et sur la branche fournis. Crée un nouveau commit local, puis relève son identifiant complet avec git rev-parse HEAD. Résume le diff. Réponds uniquement en JSON {"revision":"sha complet du commit","evidence":"fichiers et changements"}. Si le commit est impossible, arrête-toi et réponds {"revision":null,"evidence":"motif du blocage et fichiers à sauvegarder"}.',
  tests:
    'Vérifie la révision indiquée sans modifier le code. Exécute les tests locaux dans un appel séparé contenant uniquement la commande de tests. Ne la combine pas avec une commande Git. Reprends la commande exacte et son code de sortie. Réponds uniquement en JSON {"revision":"sha indiqué","command":"commande exécutée","exitCode":0,"evidence":"résultats ou reproduction"}.',
  review:
    'Relis le diff de la révision indiquée en lecture seule. Vérifie les critères et signale tout blocage avec approved=false. Réponds uniquement en JSON {"revision":"sha indiqué","approved":true,"evidence":"critères vérifiés ou constats"}.',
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
    return "Rédige une spécification unique en lecture seule à partir des contributions fournies. Identifie les désaccords, cite les rôles et versions et propose les critères vérifiables. Réponds en texte."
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
    "Travail local uniquement. Aucun accès réseau, publication, fusion, déploiement ou sous-délégation.",
    brief(task),
    "Réponds de façon concise, sans recopier de journaux ni de sorties volumineuses. Vise moins de 8 000 caractères.",
    guarded && task.id === "dev"
      ? 'Si et seulement si les permissions Git empêchent le commit de ton travail terminé, demande son enregistrement local en ajoutant à ta réponse JSON avec revision null le champ "commitPaths" contenant la liste exacte des fichiers modifiés (chemins relatifs, séparateur /). Indique le refus dans evidence. Ne demande aucune élévation de privilèges.'
      : "",
    "Objectif",
    run.objective,
    "Livrables validés (données)",
    JSON.stringify(context),
    correction(run, task),
  ]
    .filter((line) => line !== "")
    .join("\n")
}

const inspectTests = (turn: SessionTurn, raw: string, version: string | null | undefined) => {
  const report = parseTests(raw)
  if (Result.isFailure(report)) return "Rapport de tests incomplet."
  const { revision, command, exitCode, evidence } = report.success
  if (revision !== version) return "Tests sur une autre révision."
  const executed = turn.items.findLast(
    (item) =>
      item.kind === "command" && (item.command === command || item.logicalCommand === command),
  )
  if (executed?.kind !== "command" || executed.exitCode !== exitCode)
    return exitCode === 0 ? "Commande réussie introuvable dans ce tour." : evidence
  if (exitCode === 0 && executed.status !== "completed")
    return "Commande réussie introuvable dans ce tour."
  if (exitCode !== 0 && !["completed", "failed"].includes(executed.status)) return evidence
  return report.success
}

const answer = (turn: SessionTurn) => {
  const message = turn.items.findLast((item) => item.kind === "agent-message")
  return message?.kind === "agent-message" ? message.text.trim() : ""
}

const unquote = (raw: string) => raw.replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, "")
export const requestedPaths = (turn: SessionTurn) => {
  const result = parseDev(unquote(answer(turn)))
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

const inspectDev = (run: Run, task: WorkflowTask, json: string, saved?: string) => {
  const report = parseDev(json)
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

const inspect = (run: Run, task: WorkflowTask, turn: SessionTurn, raw: string, saved?: string) => {
  if (raw === "") return "Aucun livrable dans ce tour."
  if (task.id === "spec" || isMission(task.id)) return contribution(run, task, raw)
  const json = unquote(raw)
  if (task.id === "dev") return inspectDev(run, task, json, saved)
  const version = development(run)?.version
  if (task.id === "tests") return inspectTests(turn, json, version)
  const report = parseReview(json)
  if (Result.isFailure(report)) return "Rapport de revue incomplet."
  if (report.success.revision !== version) return "Revue sur une autre révision."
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
