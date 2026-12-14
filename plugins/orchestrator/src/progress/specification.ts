import { Result, Schema } from "effect"

import { expressesDoubt, question, readReply } from "./clarifications.ts"

export const specificationInstructions = [
  "Réponds uniquement en JSON avec exactement ces six champs.",
  '{"objective":"objectif","scope":"périmètre et exclusions","criteria":["critère vérifiable"],"tasks":["tâche"],"risks":[],"openQuestions":[]}',
  "Chaque texte doit être non vide, sans espaces au début ou à la fin. Décris au moins un critère et une tâche. Liste les risques et les questions sous forme de textes.",
  "Ne suppose aucun choix manquant. Toute question ouverte suspend la validation.",
].join("\n")

const text = Schema.NonEmptyString.check(Schema.isTrimmed())
const specification = Schema.Struct({
  objective: text,
  scope: text,
  criteria: Schema.NonEmptyArray(text),
  tasks: Schema.NonEmptyArray(text),
  risks: Schema.Array(text),
  openQuestions: Schema.Array(text),
})
const decode = Schema.decodeUnknownResult(specification, { onExcessProperty: "error" })

const list = (items: readonly string[]) => items.map((item) => "- " + item).join("\n")

export const readSpecification = (value: unknown) => {
  const parsed = decode(value)
  if (Result.isFailure(parsed)) return "Spécification incomplète ou non conforme au format demandé."
  const { objective, scope, criteria, tasks, risks, openQuestions } = parsed.success
  const doubts = [objective, scope, ...criteria, ...tasks, ...risks].filter(expressesDoubt)
  const questions = [...openQuestions, ...doubts]
  if (questions.length > 0) return question(questions.join("\n"), objective)
  const evidence = [
    "Objectif\n" + objective,
    "Périmètre\n" + scope,
    "Critères d’acceptation\n" + list(criteria),
    "Tâches\n" + list(tasks),
    "Risques\n" + (risks.length > 0 ? list(risks) : "Aucun signalé."),
  ].join("\n\n")
  return { specification: parsed.success, evidence }
}

const legacyReport = (evidence: string) => {
  const reply = readReply(evidence)
  return typeof reply !== "string" && "value" in reply
}

// The approval decision still needs the workflow gate and independent turn verification.
export const isCompleteSpecification = (
  result: Schema.Json,
  structured: boolean | undefined,
): boolean => {
  if (typeof result !== "object" || result === null || !("evidence" in result)) return false
  if ("question" in result || "error" in result || "status" in result) return false
  const evidence = result["evidence"]
  if (typeof evidence !== "string" || evidence.trim() === "") return false
  if (structured !== true) return legacyReport(evidence)
  const report = readSpecification(result["specification"])
  return typeof report !== "string" && "evidence" in report && report.evidence === evidence
}
