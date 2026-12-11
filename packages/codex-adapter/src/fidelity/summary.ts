import type { PairResult } from "./pair.ts"

const details = (pair: PairResult) =>
  pair.parts.flatMap((part) =>
    part.missing === undefined
      ? part.differences.map(
          (difference) =>
            `${part.part}.${difference.property} codex=${difference.codex} kit=${difference.kit}`,
        )
      : [`${part.part}: no ${part.missing} element`],
  )

/** Readable lines: totals, then one line per pair that does not match. */
export const summarize = (
  appVersion: string,
  profile: string,
  pairs: ReadonlyArray<PairResult>,
) => {
  const count = (status: PairResult["status"]) =>
    pairs.filter((pair) => pair.status === status).length
  const totals = (["match", "drift", "incomplete", "no-reference"] as const)
    .map((status) => `${count(status)} ${status}`)
    .join(", ")
  const head = `Codex ${appVersion}, profile ${profile}: ${pairs.length} measurement(s) (pairs x themes): ${totals}`
  const lines = pairs
    .filter((pair) => pair.status !== "match")
    .map((pair) => `${pair.status} ${pair.id} [${pair.theme}] ${details(pair).join("; ")}`)
  return [head, ...lines]
}
