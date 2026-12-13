import { DateTime, Effect, FileSystem, Option, Path, Schema } from "effect"

import { DoctorError } from "../../../errors.ts"
import { Layout } from "../../../layout.ts"
import { AppProbe } from "../../../qualification/probe.ts"
import { qualify } from "../../../qualification/qualify.ts"
import { stop } from "../inspect.ts"
import { ensureStopped } from "./install.ts"
import { currentInstall, startCopy, withWindowsProfile } from "./start.ts"

/** Debugging port of the copy started by `doctor` (and by `launch` after a new build). */
export const DOCTOR_PORT = 9339

export interface DoctorOptions {
  readonly port: number
  /** Use a copy already running with this debugging port; leave it running. */
  readonly attach: boolean
  readonly dev: boolean
  readonly examples?: boolean | undefined
  /** Also measure the kit against the app (docs/specs/fidelity.md). */
  readonly fidelity: boolean
  /** Require complete evidence on an isolated copy prepared by the caller. */
  readonly strict?: boolean
}

const Conformance = Schema.Struct({
  appVersion: Schema.String.check(Schema.isPattern(/^\d+(?:\.\d+)+(?:-[\w.-]+)?$/u)),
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
      yield* startCopy(manifest, {
        debugPort: Option.some(options.port),
        dev: options.dev,
        examples: options.examples,
      })
    }),
    () =>
      stop.pipe(
        Effect.tap((pids) => Effect.logInfo(`stopped the copy (${pids.join(", ")})`)),
        Effect.catch((error) => Effect.logWarning(`could not stop the copy: ${error.message}`)),
      ),
  )

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const reportDirectory = (version: string, strict: boolean) =>
  Effect.gen(function* () {
    const layout = yield* Layout
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const directory = path.join(layout.reportsDir, version)
    yield* fs.makeDirectory(directory, { recursive: true })
    return strict ? yield* fs.makeTempDirectory({ directory, prefix: "run-" }) : directory
  })

const markdown = (
  generatedAt: string,
  conformance: typeof Conformance.Type,
  fidelity: typeof Fidelity.Type | null,
  qualification: ReturnType<typeof qualify>,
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
    "## Qualification des capacités",
    "",
    ...qualification.summary.map((line) => `- ${line}`),
    "",
  ].join("\n")

// Older cores and normal user profiles have no strict probe. Never retry with the navigating one.
const runProbe = (probe: AppProbe["Service"], port: number, name: string) =>
  probe.run(port, name).pipe(
    Effect.mapError((error) =>
      error.message.includes("unknown probe conformance-strict")
        ? new DoctorError({
            message:
              'strict probe unavailable: use a disposable main window with an exact adapter profile and plugins["codex-adapter"].config.qualification enabled',
          })
        : error,
    ),
  )

/**
 * Checks the running build: starts the copy with a debugging port (or attaches to one), waits
 * for the core, runs its conformance probe (and the fidelity probe), writes the reports to
 * <root>/reports/<app version>/ (a separate run directory in strict mode).
 */
export const doctor = (options: DoctorOptions) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const probe = yield* AppProbe
    const strict = options.strict === true
    if (strict && !options.attach) {
      return yield* new DoctorError({
        message: "strict qualification requires an isolated attached copy",
      })
    }
    if (!options.attach) yield* ownCopy(options)
    yield* probe.ready(options.port)
    const startedAt = DateTime.formatIso(yield* DateTime.now)
    const name = strict ? "conformance-strict" : "conformance"
    const rawConformance = yield* runProbe(probe, options.port, name)
    const diagnostics = yield* probe.diagnostics(options.port)
    const conformance = yield* decode(Conformance, name, rawConformance)
    const rawFidelity = options.fidelity ? yield* probe.run(options.port, "fidelity") : null
    const fidelity = rawFidelity === null ? null : yield* decode(Fidelity, "fidelity", rawFidelity)
    const finishedAt = DateTime.formatIso(yield* DateTime.now)
    const qualification = qualify({
      conformance: rawConformance,
      fidelity: rawFidelity,
      diagnostics,
      startedAt,
      finishedAt,
    })
    const dir = yield* reportDirectory(conformance.appVersion, strict)
    const report = { ...conformance, diagnostics, report: rawConformance }
    yield* fs.writeFileString(path.join(dir, "conformance.json"), json(report))
    if (rawFidelity !== null)
      yield* fs.writeFileString(path.join(dir, "fidelity.json"), json(rawFidelity))
    yield* fs.writeFileString(
      path.join(dir, "summary.md"),
      markdown(finishedAt, conformance, fidelity, qualification),
    )
    yield* fs.writeFileString(path.join(dir, "qualification.json"), json(qualification))
    return {
      reports: dir,
      ok: strict ? qualification.ok : conformance.ok,
      qualification,
      summary: [
        ...conformance.summary,
        ...(fidelity?.summary ?? []),
        ...(strict ? qualification.summary : []),
      ],
    }
  }).pipe(Effect.scoped, withWindowsProfile(options.dev))
