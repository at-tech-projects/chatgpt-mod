import type { Schema } from "effect"

export interface Proof {
  readonly text: string
  readonly command?: string
  readonly version?: string
  readonly turnId?: string
  readonly verifiedCommit?: boolean
  /** How the agent's turn ended when it produced no report. */
  readonly turnStatus?: "failed" | "interrupted"
}
export const opaqueReference = /^(?:[a-f\d]{32,64}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/iu
export const joinParts = (...parts: readonly (string | undefined)[]) =>
  parts.filter(Boolean).join(" · ")
export const reference = (value: string | undefined, raw: boolean) =>
  value !== undefined && (raw || !opaqueReference.test(value)) ? value : undefined

const turnEnds = {
  failed: "Le tour a échoué chez le fournisseur du modèle.",
  interrupted: "Le tour a été interrompu avant sa fin.",
} as const

// Codes returned by the host for an agent's working copy, as "Worktree · <code>".
const worktreeCodes: Readonly<Record<string, string>> = {
  Conflict:
    "La copie de travail est déjà occupée, ou ses modifications ne se combinent pas avec la branche du ticket.",
  Dirty: "La copie de travail contient des modifications ou une opération Git en cours.",
  Diverged: "La branche du ticket a avancé depuis la sauvegarde des modifications.",
  InvalidRequest:
    "Cette version de chatgpt-mod ne sait pas faire cette opération sur la copie de travail. Mettez chatgpt-mod à jour.",
  PermissionDenied:
    "L’accès au projet ou la configuration du dépôt refuse cette opération sur la copie de travail.",
  Unavailable: "La copie de travail est indisponible pour le moment.",
  Unconfirmed:
    "L’opération sur la copie de travail n’a pas été confirmée. Vérifiez la copie avant de reprendre.",
  Unsupported: "Cette installation ne prend pas en charge les copies de travail dédiées.",
  WrongScope: "La copie de travail appartient à une autre discussion ou à un autre projet.",
}

/**
 * A sentence for a raw status or host code. Other text is returned unchanged. The raw value
 * stays in the technical details.
 */
export const plainText = (text: string) => {
  const value = text.trim()
  if (value === "failed" || value === "interrupted") return turnEnds[value]
  const code = /^Worktree · (\w+)$/u.exec(value)?.[1]
  if (code === undefined) return text
  return worktreeCodes[code] ?? "La copie de travail a refusé l’opération."
}

const turnStatus = (result: object): Pick<Proof, "turnStatus"> =>
  "status" in result && (result.status === "failed" || result.status === "interrupted")
    ? { turnStatus: result.status }
    : {}

export const reportFields = (result: Schema.Json): Proof => {
  if (result === null || typeof result !== "object") return { text: "" }
  const text =
    "question" in result
      ? result["question"]
      : "error" in result
        ? result["error"]
        : "evidence" in result
          ? result["evidence"]
          : ""
  return {
    text: typeof text === "string" ? text : "",
    ...("command" in result &&
      typeof result["command"] === "string" && { command: result["command"] }),
    ...("turnId" in result && typeof result["turnId"] === "string" && { turnId: result["turnId"] }),
    ...turnStatus(result),
  }
}

// The person reads a sentence. Turn identifiers and raw codes stay in the technical details.
const readable = (proof: Proof) =>
  proof.turnStatus === undefined ? plainText(proof.text) : turnEnds[proof.turnStatus]

export const proofBody = (proof: Proof, raw = false) =>
  joinParts(
    proof.verifiedCommit === true
      ? "Commit local vérifié. Rapport de l’agent avant vérification"
      : undefined,
    raw ? proof.text : readable(proof),
    proof.command,
    raw ? proof.turnId : undefined,
  )
export const rawProof = (proof: Proof) => joinParts(proof.version, proofBody(proof, true))
