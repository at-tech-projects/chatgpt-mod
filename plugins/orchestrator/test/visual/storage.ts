import { openStorage, PluginContext, Storage } from "@chatgpt-mod/sdk"
import { fakeStorage } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { split } from "../../src/refinement/guidance.ts"
import { initialState, refinementStore, replacePart } from "../../src/refinement/state.ts"
import { projectPreferences } from "../../src/tracking/preferences.ts"
const owner = { id: "orchestrator", name: "Orchestrator", publish: () => Effect.void }
export const draftStorage = (projectId: string) =>
  Effect.runSync(
    openStorage({ projectId, chatId: null }).pipe(
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, owner),
    ),
  )

export const hasSheet = (name: string) =>
  name === "pending" || name === "paused" || name === "decision"
export const prepareStorage = async (name: string) => {
  const storage = fakeStorage()
  if (hasSheet(name)) {
    const initial = initialState("Exporter les documents", "Saisie personnelle")
    const sheet = {
      ...initial,
      questions: "Quels formats proposer ?",
      paused: name === "paused",
      parts:
        name === "pending"
          ? replacePart(
              { ...initial, parts: split(initial, ["Exporter en CSV", "Exporter en PDF"]) },
              0,
              { pending: true },
            ).parts
          : [],
    }
    await Effect.runPromise(
      openStorage({ projectId: "project", chatId: "chat" }).pipe(
        Effect.flatMap((db) => db.compareAndSet(refinementStore({ kind: "sqlite" }), 0, sheet)),
        Effect.provideService(Storage, storage),
        Effect.provideService(PluginContext, owner),
      ),
    )
  }
  await Effect.runPromise(
    projectPreferences("project").pipe(
      Effect.flatMap((p) =>
        p.set(0, { kind: "sqlite" }, 3, 0, {
          approval: "review",
          compaction: "suggest",
          coordination: null,
        }),
      ),
      Effect.provideService(Storage, storage),
      Effect.provideService(PluginContext, owner),
    ),
  )
  return storage
}
