import { DateTime, Effect, FileSystem, Option, Path, Schema } from "effect"

import { DoctorError } from "./errors.ts"
import { stop } from "./inspect.ts"
import { ensureStopped } from "./install.ts"
import { Layout } from "./layout.ts"
import { AppProbe } from "./probe.ts"
import { currentInstall, startCopy } from "./start.ts"

/** Debugging port of the copy started by `doctor` (and by `launch` after a new build). */
export const DOCTOR_PORT = 9339

export interface DoctorOptions {
  readonly port: number
  /** Use a copy already running with this debugging port; leave it running. */
  readonly attach: boolean
  readonly dev: boolean
  /** Also measure the kit against the app (docs/specs/fidelity.md). */
  readonly fidelity: boolean
}

const Conformance = Schema.Struct({
  appVersion: Schema.String,
  profile: Schema.String,
  ok: Schema.Boolean,
  summary: Schema.Array(Schema.String),
})
const Fidelity = Schema.Struct({ summary: Schema.Array(Schema.String) })

const decode = <A>(schema: Schema.ConstraintDecoder<A>, probe: string, value: unknown) =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError((error) => new DoctorError({ message: `${probe} report: ${error.message}` })),
  )

/** The copy, started on the doctor's port and stopped when the scope closes. */
const ownCopy = (options: DoctorOptions) =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      yield* ensureStopped
      const { manifest } = yield* currentInstall
      yield* startCopy(manifest.appDir, { debugPort: Option.some(options.port), dev: options.dev })
    }),
    () =>
      stop.pipe(
        Effect.tap((pids) => Effect.logInfo(`stopped the copy (${pids.join(", ")})`)),
        Effect.catch((error) => Effect.logWarning(`could not stop the copy: ${error.message}`)),
      ),
  )

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const markdown = (
  generatedAt: string,
  conformance: typeof Conformance.Type,
  fidelity: typeof Fidelity.Type | null,
) =>
  [
    `# chatgpt-mod doctor — Codex ${conformance.appVersion}`,
    "",
    `Généré le ${generatedAt}. Profil ${conformance.profile}. Spec : docs/specs/fidelity.md.`,
    "",
    "## Conformité de l'adaptateur",
    "",
    ...conformance.summary.map((line) => `- ${line}`),
    ...(fidelity === null
      ? []
      : ["", "## Fidélité du kit", "", ...fidelity.summary.map((line) => `- ${line}`)]),
    "",
  ].join("\n")

/**
 * Checks the running build: starts the copy with a debugging port (or attaches to one), waits
 * for the core, runs its conformance probe (and the fidelity probe), writes the reports to
 * <root>/reports/<app version>/ and stops the copy.
 */
export const doctor = (options: DoctorOptions) =>
  Effect.gen(function* () {
    const layout = yield* Layout
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const probe = yield* AppProbe
    if (!options.attach) yield* ownCopy(options)
    yield* probe.ready(options.port)
    const rawConformance = yield* probe.run(options.port, "conformance")
    // After the probe: it waits for the app to render, so anchors are on screen.
    const diagnostics = yield* probe.diagnostics(options.port)
    const conformance = yield* decode(Conformance, "conformance", rawConformance)
    const rawFidelity = options.fidelity ? yield* probe.run(options.port, "fidelity") : null
    const fidelity = rawFidelity === null ? null : yield* decode(Fidelity, "fidelity", rawFidelity)
    const dir = path.join(layout.reportsDir, conformance.appVersion)
    const generatedAt = DateTime.formatIso(yield* DateTime.now)
    yield* fs.makeDirectory(dir, { recursive: true })
    const report = { ...conformance, diagnostics, report: rawConformance }
    yield* fs.writeFileString(path.join(dir, "conformance.json"), json(report))
    if (rawFidelity !== null)
      yield* fs.writeFileString(path.join(dir, "fidelity.json"), json(rawFidelity))
    yield* fs.writeFileString(
      path.join(dir, "summary.md"),
      markdown(generatedAt, conformance, fidelity),
    )
    return {
      reports: dir,
      ok: conformance.ok,
      summary: [...conformance.summary, ...(fidelity?.summary ?? [])],
    }
  }).pipe(Effect.scoped)
