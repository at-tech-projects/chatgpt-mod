import {
  Composer,
  ConversationState,
  type Worktrees,
  type PluginContext,
  Sessions,
  type SessionWorkflow,
  type Storage,
  type StorageError,
  type TrackerError,
  type Trackers,
} from "@chatgpt-mod/sdk"
import { Deferred, Effect, type Scope } from "effect"

import { type Board, hasAssignment } from "./board.ts"
import { localGuard } from "./local-guard.ts"
import { projectPreferences } from "./preferences.ts"
import { edits, stateFor, dataSource, type State, type Prefs } from "./tracking-data.ts"
import { monitor } from "./tracking-monitor.ts"

type Services =
  | Sessions
  | ConversationState
  | SessionWorkflow
  | PluginContext
  | Storage
  | Trackers
  | Worktrees
  | Scope.Scope
type Problem = string | TrackerError | StorageError
export type Command = Effect.Effect<void, Problem, Services>
export type Launch = (work: Effect.Effect<void, never, Services>) => void

export interface Location {
  readonly chatId: string | null
  readonly projectId: string
  readonly name: string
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
    if (location.chatId === null) return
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
    const data = dataSource(state, location, prefs)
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
    return {
      board: guard ? { ...board, localGuard: guard } : board,
      location,
      authorize: monitorState.authorize,
      reload: () => {
        state.run(load, true)
      },
      sync: () => {
        state.run(data.check.pipe(Effect.andThen(monitorState.reconcile)), true)
      },
      startFirst: firstTicket(state, data, monitorState),
    }
  })

/**
 * First ticket of a session started from the new-chat screen, created then launched as the user
 * would. Waits for the board's own loading: a busy board drops a new command.
 */
const firstTicket =
  (state: State, data: ReturnType<typeof dataSource>, monitorState: ReturnType<typeof monitor>) =>
  (title: string, body: string) =>
    Effect.gen(function* () {
      const done = yield* Deferred.make<boolean>()
      while (state.view.get().busy) yield* Effect.sleep("50 millis")
      state.run(
        data.check.pipe(
          Effect.flatMap((client) =>
            client.create({ title, body, requestId: crypto.randomUUID() }),
          ),
          Effect.tap((ticket) =>
            Effect.sync(() => {
              data.saved(ticket)
            }),
          ),
          Effect.flatMap((ticket) => monitorState.action([ticket.id], "start")),
          Effect.ensuring(Deferred.succeed(done, true)),
        ),
      )
      yield* Deferred.await(done)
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
interface Controls {
  state: State
  data: ReturnType<typeof dataSource>
  prefs: Prefs
  monitorState: ReturnType<typeof monitor>
  load: Command
  changed: () => void
  protect: Command
  insert: (text: string) => Command
}

const controls = ({
  state,
  data,
  prefs,
  monitorState,
  load,
  changed,
  protect,
  insert,
}: Controls): Board => {
  const { view, patch, run } = state
  const execute = (
    ids: readonly string[],
    action: Parameters<Board["act"]>[1],
    note?: string,
    missionId?: string,
  ) => {
    run(data.check.pipe(Effect.andThen(monitorState.action(ids, action, note, missionId))))
  }
  return {
    view,
    select: (selected) => {
      patch({ selected })
    },
    refresh: () => {
      run(load)
    },
    loadMore: () => {
      run(data.page(true))
    },
    ...edits({ state, data, prefs, changed }),
    protect: () => {
      run(protect)
    },
    startBatch: (ids) => {
      execute(ids, "start")
    },
    act: (id, kind, note, missionId) => {
      execute([id], kind, note, missionId)
    },
    insertSummary: () => {
      run(insert(view.get().summary))
    },
  }
}
