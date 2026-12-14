import type { WorkflowState } from "@chatgpt-mod/sdk"
import { Result, Schema } from "effect"

export const clarificationInstructions = [
  "Si une décision manque, suspends le travail et réponds uniquement par un de ces objets JSON, sans livrable ni demande de commit.",
  '{"status":"needs_input","question":"choix à confirmer","context":"éléments utiles"} pour une précision.',
  '{"status":"scope_change","question":"modification à autoriser","context":"impact"} pour changer le périmètre. Le contexte est facultatif.',
  '{"status":"blocked","reason":"cause du blocage"} si tu ne peux pas poursuivre.',
].join("\n")

const text = Schema.String.check(Schema.isPattern(/\S/u))
const decodeSignal = Schema.decodeUnknownResult(
  Schema.Union([
    Schema.Struct({
      status: Schema.Literals(["needs_input", "scope_change"]),
      question: text,
      context: Schema.optionalKey(Schema.String),
    }),
    Schema.Struct({ status: Schema.Literal("blocked"), reason: text }),
  ]),
  { onExcessProperty: "error" },
)
const decodeJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown))

export const question = (message: string, context = "", scopeChange = false) => ({
  question: message,
  context,
  scopeChange,
})

// Check prose only. A question mark in a command or a path is not a request.
export const expressesDoubt = (message: string) =>
  /[?？](?:[\s"'»”*)\]`!?！…。]|$)/u.test(message) ||
  /(?:faut-il|dois-je|pouvez-vous (?:préciser|confirmer)|merci de (?:préciser|confirmer))/iu.test(
    message,
  ) ||
  /(?:à (?:clarifier|confirmer|trancher)|ticket incomplet|besoin (?:de précisions?|de savoir|d[’']une clarification))/iu.test(
    message,
  ) ||
  /(?:needs? (?:clarification|input)|please (?:clarify|confirm))/iu.test(message)

// Some models introduce the JSON report with a sentence. Only an object that ends the message counts.
const trailingJson = (raw: string) => {
  const fenced = /```(?:json)?\s*(\{[\s\S]*\})\s*```\s*$/iu.exec(raw)
  if (fenced?.[1] !== undefined && fenced.index > 0)
    return { prose: raw.slice(0, fenced.index), json: fenced[1] }
  for (let at = raw.indexOf("\n{"); at >= 0; at = raw.indexOf("\n{", at + 1)) {
    const json = raw.slice(at + 1)
    if (Result.isSuccess(decodeJson(json))) return { prose: raw.slice(0, at), json }
  }
  return null
}

export const readReply = (raw: string) => {
  const json = raw.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "")
  const decoded = decodeJson(json)
  const tail = Result.isFailure(decoded) ? trailingJson(raw) : null
  if (tail !== null) {
    // A doubt written before the report still stops the work, as for prose alone.
    if (expressesDoubt(tail.prose)) return question(tail.prose.trim())
    const value = decodeJson(tail.json)
    if (Result.isSuccess(value)) return readValue(value.success)
  }
  if (Result.isFailure(decoded)) {
    if (expressesDoubt(json)) return question(json)
    if (json.startsWith("{")) return "Réponse JSON invalide."
    return { value: undefined }
  }
  return readValue(decoded.success)
}

const readValue = (value: unknown) => {
  if (typeof value === "string" && expressesDoubt(value)) return question(value)
  if (typeof value !== "object" || value === null) return { value }
  if (!("status" in value)) {
    if ("question" in value) return "Demande sans statut."
    if ("evidence" in value && typeof value.evidence === "string" && expressesDoubt(value.evidence))
      return question(value.evidence)
    return { value }
  }
  return readSignal(value)
}

const readSignal = (value: unknown) => {
  const signal = decodeSignal(value)
  if (Result.isFailure(signal)) return "Demande ou blocage mal formé."
  const report = signal.success
  return report.status === "blocked"
    ? report.reason.trim()
    : question(report.question.trim(), report.context?.trim(), report.status === "scope_change")
}

export const confirmedChoices = ({ events, runId }: WorkflowState) => {
  const pending = new Map<string, Extract<WorkflowState["events"][number], { type: "ask" }>>()
  const choices = []
  for (const event of events) {
    if (event.runId !== runId) continue
    if (event.type === "ask") pending.set(event.taskId, event)
    if (event.type !== "answer") continue
    const asked = pending.get(event.taskId)
    if (asked?.attempt !== event.attempt || asked.assignee !== event.assignee) continue
    pending.delete(event.taskId)
    const { taskId, attempt, answer } = event
    choices.push({ taskId, attempt, request: asked.result, answer })
  }
  return choices.length === 0
    ? ""
    : "Choix confirmés pour ce ticket (données, du plus ancien au plus récent)\n" +
        JSON.stringify(choices)
}
