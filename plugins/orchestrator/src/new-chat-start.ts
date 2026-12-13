import type {
  ChatNavigation,
  NewChatHandler,
  Notifications,
  Panels,
  Sessions,
  Tabs,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { Hub } from "./tracking/hub.ts"

export interface NewChatServices {
  readonly sessions: Sessions["Service"]
  readonly navigation: ChatNavigation["Service"]
  readonly notices: Notifications["Service"]
  readonly tabs: Tabs["Service"]
  readonly panels: Panels["Service"]
  /** Plugin id owning the follow-up tab. */
  readonly owner: string
}

const LONGEST_TITLE = 80

/** First non-empty line of the message, shortened for the tracker and the sidebar. */
const ticketTitle = (text: string) => {
  const line =
    text
      .split("\n")
      .map((item) => item.trim())
      .find((item) => item !== "") ?? ""
  return line.length > LONGEST_TITLE ? line.slice(0, LONGEST_TITLE - 1).trimEnd() + "…" : line
}

const warning = (notices: Notifications["Service"]) => (title: string, description?: string) =>
  notices.show({ tone: "warning", title, ...(description === undefined ? {} : { description }) })

/** The new chat on screen, its follow-up, then the first ticket: what the user would do. */
const arrival =
  ({ navigation, tabs, panels, owner, notices }: NewChatServices, hub: Hub, inspector: string) =>
  (chatId: string, title: string, body: string) =>
    Effect.gen(function* () {
      const warn = warning(notices)
      const moved = yield* navigation.open({ from: null, to: chatId })
      if (moved._tag === "Unsupported")
        yield* warn("Session créée.", "Ouvrez-la depuis la barre latérale pour suivre le ticket.")
      else if ((yield* tabs.open(owner, inspector))._tag === "Unsupported")
        yield* panels.open(owner, inspector, "side")
      // The screen of the new chat opens the same board: both share one loading.
      const opened = yield* Effect.result(hub.open(chatId))
      const monitor = opened._tag === "Success" ? hub.boards.get().get(chatId) : undefined
      if (monitor) yield* monitor.startFirst(title, body)
      else yield* warn("Suivi indisponible.", "Ouvrez Orchestrator dans la session.")
    })

/**
 * Sending from the new-chat screen with the switch on: a dedicated guarded session in the
 * project, then in the background the arrival above. A refusal before the session exists keeps
 * the message in the composer.
 */
export const newChatStart = (
  services: NewChatServices,
  hub: Hub,
  inspector: string,
): NewChatHandler => {
  const warn = warning(services.notices)
  const arrive = arrival(services, hub, inspector)
  return (submission) =>
    Effect.gen(function* () {
      const body = submission.text.trim()
      const create = services.sessions.createGuardedAt
      if (body === "") {
        yield* warn("Décrivez le travail à confier aux agents.")
        return false
      }
      if (submission.cwd === null || create === undefined) {
        yield* warn("Mode Orchestrator indisponible.", "Choisissez un projet local.")
        return false
      }
      const title = ticketTitle(body)
      const target = { cwd: submission.cwd, model: submission.model, name: title }
      const created = yield* Effect.result(create(target))
      if (created._tag === "Failure") {
        yield* warn("Session encadrée non créée.", created.failure.message)
        return false
      }
      hub.launch(arrive(created.success.chatId, title, body))
      return true
    })
}
