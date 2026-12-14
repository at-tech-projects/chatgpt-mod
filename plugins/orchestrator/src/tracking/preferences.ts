import {
  defineStore,
  openStorage,
  TrackerSource,
  StorageError,
  type TrackerError,
} from "@chatgpt-mod/sdk"
import { Effect, Equal, Schema } from "effect"

import { SpecialistCount } from "../batch/workflow.ts"

const Approval = Schema.Literals(["review", "manual", "automatic"])
const Compaction = Schema.Literals(["threshold", "after-refinement", "suggest"])
export type ApprovalPolicy = typeof Approval.Type
export type CompactionPolicy = typeof Compaction.Type

export interface ProjectPolicies {
  readonly approval: ApprovalPolicy
  readonly compaction: CompactionPolicy
  /** A visible coordination model chosen for this project, or null for the automatic choice. */
  readonly coordination: string | null
}

const Coordination = Schema.NullOr(Schema.NonEmptyString.check(Schema.isTrimmed()))

const Preferences = Schema.Struct({
  approval: Approval.pipe(Schema.withDecodingDefaultKey(Effect.succeed("review"))),
  compaction: Compaction.pipe(Schema.withDecodingDefaultKey(Effect.succeed("threshold"))),
  source: TrackerSource,
  concurrency: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 12 })),
  specialists: SpecialistCount.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
  coordination: Coordination.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
const preferences = defineStore("tracking", 1, Preferences)
export const defaultPreferences: typeof Preferences.Type = {
  source: { kind: "sqlite" },
  concurrency: 3,
  specialists: 0,
  approval: "review",
  compaction: "threshold",
  coordination: null,
}

export const projectPreferences = (projectId: string, sourceBusy?: () => boolean) =>
  Effect.gen(function* () {
    const storage = yield* openStorage({ projectId, chatId: null })
    const read = storage
      .read(preferences)
      .pipe(Effect.map(({ revision, value }) => ({ revision, ...(value ?? defaultPreferences) })))
    const set = (
      revision: number,
      source: TrackerSource,
      concurrency: number,
      specialists = 0,
      policies?: ProjectPolicies,
    ) =>
      Effect.gen(function* () {
        if (!Schema.is(SpecialistCount)(specialists))
          return yield* new StorageError({ code: "InvalidData" })
        const current = yield* read
        if (revision !== current.revision) return yield* new StorageError({ code: "Conflict" })
        if (!Equal.equals(source, current.source) && sourceBusy?.() === true)
          return yield* Effect.fail(
            "Un suivi du projet est actif. Attendez la fin des opérations ou arrêtez les agents avant de changer de source.",
          )
        return yield* storage.compareAndSet(preferences, revision, {
          source,
          concurrency,
          specialists,
          approval: policies ? policies.approval : current.approval,
          compaction: policies ? policies.compaction : current.compaction,
          coordination: policies ? policies.coordination : current.coordination,
        })
      })
    return { read, set }
  })

const failures: Record<TrackerError["code"], string> = {
  InvalidRequest: "Vérifiez le titre, le contenu et le nom du dépôt.",
  PermissionDenied: "Accès au tracker refusé. Vérifiez les autorisations du projet.",
  Unsupported: "Le tracker nécessite une version compatible du cœur.",
  Unavailable: "Source indisponible. Vérifiez le tracker, la connexion et les autorisations.",
  Conflict: "Le ticket a changé. Actualisez avant de continuer.",
  Unconfirmed: "Écriture non confirmée. Vérifiez la source avant une nouvelle demande.",
  Corrupt: "Données illisibles. Vérifiez le fichier avant de poursuivre.",
}

export const explain = (error: string | TrackerError | StorageError) => {
  if (typeof error === "string") return error
  if (error._tag === "TrackerError") return failures[error.code]
  if (error.code === "Conflict") return "Projet modifié ailleurs. Actualisez les paramètres."
  if (error.code === "InvalidData") return "Les paramètres du projet sont invalides."
  if (error.code === "InvalidRequest") return "Vérifiez les paramètres de la source."
  return "Stockage local indisponible · " + error.code
}
