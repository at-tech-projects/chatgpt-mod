import {
  type AppServer,
  Conversation,
  type ConversationState,
  type Events,
  type Sessions,
  type SessionThread,
  type TurnInfo,
} from "@chatgpt-mod/sdk"
import { Effect, Function } from "effect"

import type { AdapterEnvironment } from "../plugin.ts"
import { makeSessions } from "../sessions/host.ts"
import type { Witness } from "./behavior.ts"

type Turns = NonNullable<Witness["turns"]>

const otherRoot = (roots: ReadonlyArray<SessionThread>, a: string) => {
  if (
    roots.length !== 2 ||
    !roots.some((thread) => thread.id === a) ||
    roots.some(
      (thread) =>
        thread.parentThreadId !== null || thread.forkedFromId !== null || thread.ephemeral,
    )
  )
    return
  return roots.find((thread) => thread.id !== a)?.id
}

// Bind identities before any events. The test driver alone starts turns and changes chats.
const capture = (a: string, b: string, child: string, sessions: Sessions["Service"]) => {
  const turns: Array<Omit<Turns[number], "turn"> & { id: string }> = []
  const latest = (id: string, limit: number) =>
    sessions
      .listTurns(id, { limit, sortDirection: "desc" })
      .pipe(Effect.map((page) => page.data.map((turn) => turn.id).toReversed()))
  const expires = performance.now() + 120_000
  return {
    active: () => performance.now() < expires,
    record: (event: TurnInfo, visible: string | null) => {
      // The fifth event already proves a duplicate or an unexpected turn.
      if (turns.length >= 5) return
      const chat =
        event.chatId === a
          ? "A"
          : event.chatId === b
            ? "B"
            : event.chatId === child
              ? "child"
              : "other"
      turns.push({
        chat: visible === (turns.length === 0 ? a : b) ? chat : "other",
        id: event.turnId,
        active: event.active,
        origin: event.origin,
      })
    },
    // An event's arrival index cannot prove its order. Compare server turn IDs independently.
    finish: (visible: string | null) =>
      Effect.gen(function* () {
        if (visible !== a) return
        const history = yield* Effect.all([latest(a, 2), latest(b, 1), latest(child, 1)])
        const ids = history.flat()
        if (ids.length !== 4 || new Set(ids).size !== 4) return
        return turns.map(({ id, chat, active, origin }) => ({
          chat,
          active,
          origin,
          turn: ids.indexOf(id) + 1,
        }))
      }).pipe(Effect.orElseSucceed(Function.constUndefined)),
  }
}

/** Opt-in, read-only and single-use. Only the anonymized trace leaves the renderer. */
export const installRoutingWitness = (
  env: AdapterEnvironment,
  events: Events["Service"],
  conversation: ConversationState["Service"],
  server: AppServer["Service"],
) =>
  Effect.gen(function* () {
    const sessions = makeSessions(server)
    const context = yield* Effect.context()
    let recording: ReturnType<typeof capture> | undefined
    yield* events.listen(Conversation.TurnStarted, (event) => {
      if (recording?.active() === true) recording.record(event, conversation.current.get().chatId)
      else recording = undefined
    })
    const start = Effect.gen(function* () {
      recording = undefined
      const a = conversation.current.get().chatId
      if (a === null) return false
      const roots = yield* sessions.list({ limit: 3 })
      const b = otherRoot(roots.data, a)
      if (roots.nextCursor !== null || b === undefined) return false
      const page = yield* sessions.children(a, { limit: 2 })
      const child = page.data[0]?.id
      if (
        child === undefined ||
        child === b ||
        page.data.length !== 1 ||
        page.nextCursor !== null ||
        conversation.current.get().chatId !== a
      )
        return false
      recording = capture(a, b, child, sessions)
      return true
    }).pipe(Effect.orElseSucceed(() => false))
    env.probe?.("routing.start", () => Effect.runPromiseWith(context)(start))
    return (): Effect.Effect<Witness["turns"]> => {
      const current = recording
      recording = undefined
      return current?.active() === true
        ? current.finish(conversation.current.get().chatId)
        : Effect.sync(Function.constUndefined)
    }
  })
