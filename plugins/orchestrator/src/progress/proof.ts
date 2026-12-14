import type { Schema } from "effect"

export interface Proof {
  readonly text: string
  readonly command?: string
  readonly version?: string
  readonly turnId?: string
  readonly verifiedCommit?: boolean
}
export const opaqueReference = /^(?:[a-f\d]{32,64}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/iu
export const joinParts = (...parts: readonly (string | undefined)[]) =>
  parts.filter(Boolean).join(" · ")
export const reference = (value: string | undefined, raw: boolean) =>
  value !== undefined && (raw || !opaqueReference.test(value)) ? value : undefined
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
  }
}
export const proofBody = (proof: Proof, raw = false) =>
  joinParts(
    proof.verifiedCommit === true
      ? "Commit local vérifié. Rapport de l’agent avant vérification"
      : undefined,
    proof.text,
    proof.command,
    reference(proof.turnId, raw),
  )
export const rawProof = (proof: Proof) => joinParts(proof.version, proofBody(proof, true))
