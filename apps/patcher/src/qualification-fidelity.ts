import { Option, Schema } from "effect"

const Reference = Schema.Struct({
  id: Schema.NonEmptyString,
  scene: Schema.NonEmptyString,
  parts: Schema.NonEmptyArray(Schema.NonEmptyString),
})

const Part = Schema.Struct({
  part: Schema.NonEmptyString,
  missing: Schema.optionalKey(Schema.Literals(["codex", "kit"])),
  differences: Schema.Array(Schema.Unknown),
})

const Pair = Schema.Struct({
  id: Schema.NonEmptyString,
  scene: Schema.NonEmptyString,
  theme: Schema.Literals(["light", "dark"]),
  status: Schema.Literals(["match", "drift", "incomplete", "no-reference"]),
  parts: Schema.Array(Part),
})

const Fidelity = Schema.Struct({
  kind: Schema.Literal("fidelity"),
  source: Schema.optionalKey(Schema.Literal("observed")),
  appVersion: Schema.NonEmptyString,
  profile: Schema.NonEmptyString,
  generatedAt: Schema.String,
  themes: Schema.Array(Schema.String),
  pairs: Schema.Array(Pair),
})

const themes = ["dark", "light"]

const issue = (status: "missing" | "invalid" | "broken", detail: string, id = "fidelity") => ({
  id,
  status,
  detail,
})

const sameNames = (expected: readonly string[], actual: readonly string[]) =>
  expected.length === actual.length &&
  new Set(expected).size === expected.length &&
  expected.every((name) => actual.includes(name))

const mismatch = (ref: typeof Reference.Type, pair: typeof Pair.Type) => {
  if (pair.scene !== ref.scene) return `expected scene ${ref.scene}, got ${pair.scene}`
  if (pair.status !== "match") return pair.status
  const parts = pair.parts.map((part) => part.part)
  if (!sameNames(ref.parts, parts)) return "incomplete parts"
  const invalid = pair.parts.find(
    (part) => part.missing !== undefined || part.differences.length > 0,
  )
  return invalid === undefined ? undefined : `inconsistent match for ${invalid.part}`
}

const comparePairs = (refs: readonly (typeof Reference.Type)[], report: typeof Fidelity.Type) => {
  const issues: Array<ReturnType<typeof issue>> = []
  const pending = new Map<string, typeof Reference.Type>()
  for (const ref of refs) {
    for (const theme of themes) {
      const key = `${ref.id} [${theme}]`
      if (pending.has(key)) issues.push(issue("invalid", `duplicate reference ${key}`))
      pending.set(key, ref)
    }
  }
  for (const pair of report.pairs) {
    const key = `${pair.id} [${pair.theme}]`
    const ref = pending.get(key)
    if (ref === undefined) {
      issues.push(issue("invalid", `duplicate or unexpected ${key}: ${pair.status}`))
      continue
    }
    pending.delete(key)
    const reason = mismatch(ref, pair)
    if (reason !== undefined) {
      const status = pair.status === "no-reference" ? "missing" : "broken"
      issues.push(issue(status, `${ref.scene} / ${pair.id}: ${reason}`, `fidelity.${pair.theme}`))
    }
  }
  for (const [key, ref] of pending) issues.push(issue("missing", `${ref.scene} / ${key}`))
  return issues
}

/** The expected scenes and parts come from the adapter profile, independently of the measurements. */
export const fidelityIssues = (
  plan: unknown,
  raw: unknown,
  identity: { readonly appVersion: string; readonly profile: string; readonly generatedAt: string },
  finishedAt: string,
) => {
  if (raw === null || raw === undefined) return [issue("missing", "fidelity not measured")]
  const refs = Schema.decodeUnknownOption(Schema.NonEmptyArray(Reference))(plan)
  const decoded = Schema.decodeUnknownOption(Fidelity)(raw)
  if (Option.isNone(refs)) return [issue("invalid", "missing or invalid fidelity plan")]
  if (Option.isNone(decoded)) return [issue("invalid", "invalid fidelity report")]
  const report = decoded.value
  if (identity.appVersion !== report.appVersion || identity.profile !== report.profile) {
    return [issue("invalid", "fidelity build/profile mismatch")]
  }
  const time = Date.parse(report.generatedAt)
  if (!(Date.parse(identity.generatedAt) <= time && time <= Date.parse(finishedAt))) {
    return [issue("invalid", "fidelity outside this run")]
  }
  if (!sameNames(themes, report.themes)) return [issue("invalid", "expected dark and light themes")]
  return comparePairs(refs.value, report)
}
