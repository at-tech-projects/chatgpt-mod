import type { Part, RefinementState } from "./state.ts"

const bullet = /^\s*(?:[-*•+] |\d+[.)] )\s*/u
const interrogative =
  /^(?:quels?|quelles?|comment|pourquoi|quand|où|est-ce|peu[xt]-tu|voulez-vous|souhaitez-vous|faut-il|dois-je|préférez-vous)\b/iu

// A reply is only a possible source for an explicit review. Never interpret it as a command.
export const isQuestion = (text: string) => {
  const clean = text.trim().replace(/[*_`>”»"\s]+$/u, "")
  return (
    /[?？]$/u.test(clean) ||
    /^(?:aucun ticket|pas de ticket|il n[’']y a (?:aucun|pas de) ticket)\b/iu.test(clean) ||
    /^[^\n]*[?？]\s*\n\s*(?:[-*•+] |\d+[.)] )/u.test(clean) ||
    (!clean.includes("\n") && interrogative.test(clean.replace(bullet, "")))
  )
}

const candidates = (text: string) => {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
  const list = lines.filter((line) => bullet.test(line))
  if (list.length > 1) return list.map((line) => line.replace(bullet, ""))
  const phrases = text.split(/;|\bet aussi\b|\bpuis\b|\bet (?=\p{L}+(?:er|ir|re)\b)/iu)
  if (phrases.length > 1) return phrases
  return lines.length > 1 && !lines.some((line) => /[.:!?]$/u.test(line)) ? lines : []
}

export const outcomes = (text: string) => [
  ...new Set(
    candidates(text)
      .map((line) => line.trim())
      .filter((line) => line !== "" && !isQuestion(line)),
  ),
]

export const guide = (state: RefinementState) => {
  if (!state.idea.trim()) return "Quel problème rencontrez-vous, et dans quelle situation ?"
  if (state.questions.trim())
    return "Quelle question faut-il trancher en premier ? Notez le choix dans les décisions ou reportez-le."
  if (
    !state.criteria.trim() &&
    !/(?:quand |lorsque |par exemple|je vérifie|si .+,|critère|alors )/iu.test(state.idea)
  ) {
    if (!state.outcome.trim()) return "Pour qui et quel résultat concret changerait la situation ?"
    return "Quel exemple permet de vérifier ce résultat ? Précisez l’action et ce qui doit se passer."
  }
  if (!state.scope.trim() && state.target)
    return "Ce changement complète-t-il le ticket ou mérite-t-il une extension distincte ?"
  return "Relisez la proposition. Vous pouvez préciser les limites ou passer directement à l’éditeur."
}

const section = (name: string, value: string) =>
  value.trim() ? "## " + name + "\n" + value.trim() : ""

export const proposal = (s: RefinementState) =>
  [
    s.idea.trim(),
    section("Résultat attendu", s.outcome),
    section("Périmètre", s.scope),
    section("Exemples et critères", s.criteria),
    section("Décisions", s.decisions),
    section("Questions ouvertes", s.questions),
    section("Idées différées", s.deferred),
  ]
    .filter(Boolean)
    .join("\n\n")

export const split = (state: RefinementState, titles: readonly string[]): Part[] => {
  const context = proposal({ ...state, idea: "", outcome: "" })
  return titles.map((title) => ({
    title: title.slice(0, 256),
    body: [title, context].filter(Boolean).join("\n\n"),
    selected: true,
    depends: [],
    confirmedLinks: null,
    createdId: null,
    pending: false,
  }))
}
