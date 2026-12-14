import {
  ChatNavigation,
  Composer,
  type NewChatHandler,
  type SessionError,
  type SessionTurn,
  PluginContext,
  type Trackers,
  type Storage,
  Notifications,
  Panels,
  Sessions,
  Tabs,
  Workspace,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { sessionCapacity } from "../batch/places.ts"
import { discuss, followUp } from "./discussion.ts"
import type { Hub } from "./hub.ts"

interface NewChatServices {
  readonly refresh: Effect.Effect<void>
  readonly sessions: Sessions["Service"]
  readonly navigation: ChatNavigation["Service"]
  readonly notices: Notifications["Service"]
  readonly tabs: Tabs["Service"]
  readonly panels: Panels["Service"]
  /** Plugin id owning the follow-up tab. */
  readonly owner: string
}

const LONGEST_TITLE = 80

/** First non-empty line of the message, shortened for the sidebar. */
const chatTitle = (text: string) => {
  const line =
    text
      .split("\n")
      .map((item) => item.trim())
      .find((item) => item !== "") ?? ""
  return line.length > LONGEST_TITLE ? line.slice(0, LONGEST_TITLE - 1).trimEnd() + "…" : line
}

const warning = (notices: Notifications["Service"]) => (title: string, description?: string) =>
  notices.show({ tone: "warning", title, ...(description === undefined ? {} : { description }) })

/** Open the conversation only after its first message was accepted. */
const arrival =
  ({ navigation, tabs, panels, owner, notices }: NewChatServices, hub: Hub, inspector: string) =>
  (chatId: string) =>
    Effect.gen(function* () {
      const warn = warning(notices)
      const moved = yield* navigation.open({ from: null, to: chatId })
      if (moved._tag === "Unsupported")
        yield* warn(
          "Session créée.",
          "Ouvrez-la depuis la barre latérale pour poursuivre la discussion.",
        )
      else if ((yield* tabs.open(owner, inspector))._tag === "Unsupported")
        yield* panels.open(owner, inspector, "side")
      // The screen of the new chat opens the same board: both share one loading.
      const opened = yield* Effect.result(hub.open(chatId))
      if (opened._tag === "Failure")
        yield* warn("Suivi indisponible.", "Ouvrez Orchestrator dans la session.")
    })

const newChatStart = (
  services: NewChatServices,
  hub: Hub,
  inspector: string,
  send: (id: string, text: string) => Effect.Effect<SessionTurn, SessionError | string>,
): NewChatHandler => {
  const warn = warning(services.notices)
  const arrive = arrival(services, hub, inspector)
  return (submission) =>
    Effect.gen(function* () {
      const body = submission.text.trim()
      const create = services.sessions.createGuardedAt
      if (body === "") {
        yield* warn("Écrivez un message pour commencer la discussion.")
        return false
      }
      if (submission.cwd === null || create === undefined) {
        yield* warn("Mode Orchestrator indisponible.", "Choisissez un projet local.")
        return false
      }
      const title = chatTitle(body)
      const target = { cwd: submission.cwd, model: submission.model, name: title }
      const created = yield* Effect.result(
        create(target, { maxConcurrentThreads: sessionCapacity }),
      )
      if (created._tag === "Failure") {
        yield* warn("Session encadrée non créée.", created.failure.message)
        return false
      }
      const { chatId } = created.success
      // A project added from the sidebar may not have reached the debounced workspace yet.
      yield* services.refresh
      // The board reserves delegation on attach. Only this first user submission precedes it.
      const sent = yield* Effect.result(send(chatId, body))
      if (sent._tag === "Failure") {
        yield* warn(
          "Premier envoi non confirmé.",
          "Vérifiez la session créée avant de renvoyer le brouillon.",
        )
        return false
      }
      // Let the composer acknowledge and clear the accepted submission before routing away.
      hub.launch(Effect.yieldNow.pipe(Effect.andThen(arrive(chatId))))
      return true
    })
}

export const setupNewChat = (hub: Hub, inspector: string) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<Sessions | PluginContext | Storage | Trackers>()
    yield* (yield* Composer).transformPrompts(({ chatId, text }) =>
      followUp(hub.boards.get(), chatId, text),
    )
    return newChatStart(
      {
        sessions: yield* Sessions,
        refresh: (yield* Workspace).refresh,
        navigation: yield* ChatNavigation,
        notices: yield* Notifications,
        tabs: yield* Tabs,
        panels: yield* Panels,
        owner: (yield* PluginContext).id,
      },
      hub,
      inspector,
      (id, text) => discuss(hub.boards.get(), id, text).pipe(Effect.provideContext(context)),
    )
  })
