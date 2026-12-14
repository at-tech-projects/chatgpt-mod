import { outcomes, proposal, split } from "./guidance.ts"
import { remaining } from "./plan.ts"
import { initialState, type Part, type RefinementState, started } from "./state.ts"
import { ticketPlan } from "./ticket-table.ts"

type Plan = NonNullable<ReturnType<typeof ticketPlan>>

// FNV-1a over the rows. Enough to recognize the same proposal, never used as a secret.
const hash = (text: string) => {
  let value = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    value ^= text.codePointAt(i) ?? 0
    value = Math.imul(value, 0x01000193) >>> 0
  }
  return value.toString(16).padStart(8, "0")
}

/** Identifies a proposed split by its rows, whatever the text around the table. */
const planKey = (plan: Plan) =>
  hash(JSON.stringify(plan.rows.map(({ title, body, depends }) => [title, body, depends])))

const planParts = (state: RefinementState, plan: Plan): Part[] => {
  const context = plan.context
    ? "## Contexte commun (seul le périmètre ci-dessus est à réaliser)\n" + plan.context
    : ""
  const shared = proposal({ ...state, idea: "", outcome: "" })
  return split(
    state,
    plan.rows.map((row) => row.title),
  ).map((part, i) => {
    const row = plan.rows[i]
    if (!row) return part
    return Object.assign({}, part, {
      body: [row.body, context, shared].filter(Boolean).join("\n\n"),
      depends: [...row.depends],
      ...(row.unresolved === "" ? {} : { unresolved: row.unresolved }),
    })
  })
}

/** Results suggested by the sheet. A recognized split also gives its key. */
export const suggested = (state: RefinementState): { parts: Part[]; plan?: string } => {
  const plan = ticketPlan(state.outcome) ?? ticketPlan(state.idea)
  if (plan) return { parts: planParts(state, plan), plan: planKey(plan) }
  const results = outcomes(state.outcome)
  const titles = results.length > 1 ? results : outcomes(state.idea)
  return { parts: split(state, titles) }
}

/** The reply holds a split that the sheet can open on. */
export const hasPlan = (reply: string) => ticketPlan(reply) !== null

/** Every selected result was written and confirmed. */
export const finished = (state: RefinementState) =>
  state.conversion !== null &&
  state.pendingTitle === null &&
  !state.parts.some((p) => p.pending || remaining(p))

/** True while a sheet holds work that a new proposal must not replace. */
const occupied = (state: RefinementState) =>
  state.paused || state.pendingTitle !== null || state.parts.length > 0 || started(state)

/**
 * The sheet opened from a split proposed in the chat. The same split resumes where it was left.
 * A finished sheet gives way to the new split. A sheet in progress is kept as it is. A sheet still
 * at the need keeps its fields and receives the proposal.
 */
export const fromProposal = (reply: string, stored?: RefinementState) => {
  const plan = ticketPlan(reply)
  const origin = "Réponse de la racine"
  if (!plan) return stored ?? initialState(reply, origin)
  const key = planKey(plan)
  if (stored?.plan === key) return stored
  if (stored !== undefined && !finished(stored) && occupied(stored)) return stored
  const base =
    stored === undefined || finished(stored)
      ? initialState(reply, origin)
      : {
          ...stored,
          idea: stored.idea.includes(reply)
            ? stored.idea
            : [stored.idea, reply].filter((text) => text.trim() !== "").join("\n\n"),
          origin: [stored.origin, origin].join(" · "),
        }
  return { ...base, parts: planParts(base, plan), plan: key }
}

/**
 * A split proposed by the last reply that no ticket came from yet. A ticket with one of the
 * proposed titles, or a sheet that already created tickets from it, hides the proposal.
 */
export const pendingProposal = (
  reply: string,
  stored: RefinementState | undefined,
  titles: readonly string[],
) => {
  const plan = ticketPlan(reply)
  if (!plan) return null
  const existing = new Set(titles.map((title) => title.trim()))
  if (plan.rows.some((row) => existing.has(row.title.trim()))) return null
  if (stored?.plan === planKey(plan) && (started(stored) || stored.conversion !== null)) return null
  return plan
}
