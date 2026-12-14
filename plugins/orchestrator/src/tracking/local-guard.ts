import { type ConversationState, defineStore, openStorage, type Sessions } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { rememberCapacity, sessionCapacity } from "../batch/places.ts"
import type { Board } from "./board.ts"
import type { Command, Follow, Location } from "./tracking.ts"

const last = defineStore("last-guarded-chat", 1, Schema.NonEmptyString)
type Client = Sessions["Service"]

const reopen = (sessions: Client, id: string, projectId: string) =>
  Effect.gen(function* () {
    const thread = yield* sessions.read(id)
    if (
      thread.id !== id ||
      (thread.projectId ?? thread.cwd) !== projectId ||
      thread.parentThreadId !== null
    )
      return yield* Effect.fail("La session n’appartient plus à ce projet.")
    if (thread.status.type === "notLoaded" && sessions.resumeGuarded)
      return yield* sessions.resumeGuarded(id)
    const proof = yield* sessions.protection(id)
    if (proof.status !== "guarded")
      return yield* Effect.fail(
        "Chat déjà chargé sans contrôle local. Relancez Codex et reprenez-le depuis le chat d’origine avant de l’ouvrir.",
      )
    return proof
  })

type Options = { readonly maxConcurrentThreads: number }

// The scheduler reloads the new session before it runs out of places.
const remember = (projectId: string, chatId: string, options?: Options) =>
  options === undefined || options.maxConcurrentThreads === sessionCapacity
    ? Effect.void
    : openStorage({ projectId, chatId }).pipe(
        Effect.flatMap((storage) => rememberCapacity(storage, options.maxConcurrentThreads)),
      )

export const localGuard = (
  { chatId, projectId }: Location,
  sessions: Client,
  conversation: ConversationState["Service"],
  follow: Follow,
  run: (work: Command) => void,
): Board["localGuard"] => {
  const create = sessions.createGuarded
  if (!create || chatId === null) return undefined
  const activate = (resume: boolean, options?: Options) =>
    Effect.gen(function* () {
      if (conversation.current.get().chatId !== chatId)
        return yield* Effect.fail("Revenez à la conversation d’origine.")
      const storage = yield* openStorage({ projectId, chatId })
      const { value, revision } = yield* storage.read(last)
      if (resume && (value === undefined || value === chatId))
        return yield* Effect.fail("Aucune session à reprendre depuis ce chat.")
      const proof =
        resume && value !== undefined
          ? yield* reopen(sessions, value, projectId)
          : yield* create(chatId, options)
      if (
        proof.status !== "guarded" ||
        proof.chatId === chatId ||
        (resume && proof.chatId !== value)
      )
        return yield* Effect.fail("Le contrôle local n’a pas été confirmé. Aucun travail envoyé.")
      if (!resume) {
        yield* storage.compareAndSet(last, revision, proof.chatId)
        yield* remember(projectId, proof.chatId, options)
      }
      yield* follow(chatId, proof.chatId)
    }).pipe(
      Effect.mapError((e) =>
        typeof e === "string" ? e : "Session non confirmée. Vérifiez le suivi avant de réessayer.",
      ),
    )
  return {
    create: (capacity) => {
      run(activate(false, capacity === undefined ? undefined : { maxConcurrentThreads: capacity }))
    },
    resume: () => {
      run(activate(true))
    },
  }
}
