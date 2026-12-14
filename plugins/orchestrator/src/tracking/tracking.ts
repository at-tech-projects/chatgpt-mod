import {
  Composer,
  ConversationState,
  type Worktrees,
  type Workspace,
  type PluginContext,
  Sessions,
  type SessionWorkflow,
  type Storage,
  type StorageError,
  type TrackerError,
  type Trackers,
} from "@chatgpt-mod/sdk"
import { Effect, type Scope } from "effect"

import { projectReader } from "../project/catalog.ts"
import { hasAssignment } from "./board.ts"
import { controls } from "./controls.ts"
import { stateFor, dataSource, type State } from "./data.ts"
import { localGuard } from "./local-guard.ts"
import { monitor } from "./monitor.ts"
import { projectPreferences } from "./preferences.ts"

type Services =
  | Sessions
  | ConversationState
  | SessionWorkflow
  | PluginContext
  | Storage
  | Trackers
  | Worktrees
  | Workspace
  | Scope.Scope
type Problem = string | TrackerError | StorageError
export type Command = Effect.Effect<void, Problem, Services>
export type Launch = (work: Effect.Effect<void, never, Services>) => void

export interface Location {
  readonly chatId: string | null
  readonly projectId: string
  readonly name: string
  readonly library?: boolean
}

export type Follow = (from: string, to: string) => Effect.Effect<void, string>

const refreshBoard = (
  location: Location,
  state: State,
  data: ReturnType<typeof dataSource>,
  monitorState: ReturnType<typeof monitor>,
) =>
  Effect.gen(function* () {
    yield* data.load
    if (location.chatId === null) {
      if (location.library === true) yield* data.page(false)
      return
    }
    const connected = yield* Effect.result(monitorState.connect)
    const page = yield* Effect.result(data.page(false))
    if (connected._tag === "Failure") return yield* Effect.fail(connected.failure)
    // A missed completion can be recovered locally even when the ticket list is unavailable.
    if (
      state.view
        .get()
        .progress.some(
          (item) => hasAssignment(item) || (page._tag === "Success" && item.state === "ready"),
        )
    )
      yield* monitorState.reconcile
    if (page._tag === "Failure") return yield* Effect.fail(page.failure)
  })

const syncBoard =
  (state: State, data: ReturnType<typeof dataSource>, monitorState: ReturnType<typeof monitor>) =>
  () => {
    state.run(
      data.check.pipe(
        Effect.andThen(monitorState.reconcile),
        Effect.andThen(data.library()),
        Effect.asVoid,
      ),
      true,
    )
  }

const completion = (state: State, location: Location, sync: () => void) => (threadId: string) => {
  const { progress, protectedSession, busy } = state.view.get()
  const root = location.chatId === threadId && protectedSession?.status === "guarded"
  const pending = root && (busy || progress.some((row) => row.state === "ready"))
  if (
    pending ||
    state.view.get().investigation?.agent === threadId ||
    progress.some((row) => hasAssignment(row, threadId))
  )
    sync()
}
export const createBoard = (
  location: Location,
  launch: Launch,
  changed: () => void,
  follow: Follow,
  sourceBusy: () => boolean,
) =>
  Effect.gen(function* () {
    const state = stateFor(location, launch)
    const prefs = yield* projectPreferences(location.projectId, sourceBusy)
    const data = dataSource(state, location, prefs, yield* projectReader(location.projectId))
    const sessions = yield* Sessions
    const composer = yield* Composer
    const conversation = yield* ConversationState
    const monitorState = monitor(state, location, sessions, data)
    const load = refreshBoard(location, state, data, monitorState)
    const guard = localGuard(location, sessions, conversation, follow, state.run)
    const board = controls({
      state,
      data,
      prefs,
      monitorState,
      load,
      changed,
      protect: requestProtection(location, sessions, conversation, follow),
      insert: (text) => insertSummary(location, text, composer, conversation),
    })
    const sync = syncBoard(state, data, monitorState)
    const models = sessions.listCoordinationModels
    const inspected = { ...board, inspectSaved: monitorState.inspect }
    const listed = models ? { ...inspected, coordinationModels: models } : inspected
    return {
      board: guard
        ? { ...listed, localGuard: guard }
        : { ...listed, projectOnly: location.chatId === null },
      location,
      authorize: monitorState.authorize,
      reload: () => {
        state.run(load, true)
      },
      onCompletion: completion(state, location, sync),
      sync,
    }
  })

const requestProtection = (
  { chatId }: Location,
  sessions: Sessions["Service"],
  conversation: ConversationState["Service"],
  follow: Follow,
) => {
  // Retain just the destination for a navigation retry, never a proof of protection.
  let pending: string | undefined
  return Effect.gen(function* () {
    if (chatId === null || conversation.current.get().chatId !== chatId)
      return yield* Effect.fail("Revenez à la conversation d’origine.")
    if (pending === undefined) {
      const receipt = yield* sessions
        .createProtected(chatId)
        .pipe(Effect.mapError(() => "Création de la session impossible."))
      if (receipt.status === "blocked") return yield* Effect.fail(receipt.reason)
      if (receipt.chatId === chatId)
        return yield* Effect.fail("Aucune session distincte confirmée.")
      pending = receipt.chatId
    }
    yield* follow(chatId, pending)
    pending = undefined
  })
}

const insertSummary = (
  { chatId }: Location,
  text: string,
  composer: Composer["Service"],
  conversation: ConversationState["Service"],
) =>
  Effect.gen(function* () {
    if (!text || chatId === null || chatId !== conversation.current.get().chatId)
      return yield* Effect.fail("Revenez à la conversation d’origine.")
    if (!(yield* composer.insert((composer.draft.get() ? "\n" : "") + text)))
      return yield* Effect.fail("Brouillon indisponible.")
  })
