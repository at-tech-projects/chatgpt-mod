import {
  ConversationState,
  Notifications,
  PluginContext,
  Tabs,
  useAgentJobs,
  writable,
  type SessionTurn,
} from "@chatgpt-mod/sdk"
import { Effect, Fiber, Schedule, Schema, Option } from "effect"
import { useEffect, useState } from "react"

import type { Board } from "../tracking/board.ts"
import { targetOf, sameAttempt, type Target } from "./target.ts"

export type AgentFeed = {
  readonly status: "loading" | "ready" | "unavailable"
  readonly items: readonly {
    id: string
    kind: "message" | "command"
    text: string
    status?: string
  }[]
}
export const agentTabId = "agent"

export const agentNavigation = Effect.gen(function* () {
  const { current } = yield* ConversationState
  const tabs = yield* Tabs
  const owner = yield* PluginContext
  const notices = yield* Notifications
  const focus = writable<Target | null>(null)
  const show = (board: Board, chatId: string, ticketId: string, missionId?: string) => {
    const target = targetOf(board.view.get(), chatId, ticketId, missionId)
    return Effect.gen(function* () {
      if (current.get().chatId !== chatId) return
      if (!target || !sameAttempt(targetOf(board.view.get(), chatId, ticketId, missionId), target))
        return
      focus.set(target)
      const result = yield* tabs.open(owner.id, agentTabId, { fullView: true })
      if (result._tag === "Unsupported")
        yield* notices.show({ tone: "warning", title: "Vue de l’agent indisponible" })
    })
  }
  return { focus, show }
})

const report = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ evidence: Schema.NonEmptyString })),
)
const message = (raw: string) =>
  Option.match(report(raw), { onSome: (item) => item.evidence, onNone: () => raw })

// Only display the agent's public replies and command lines. Keep internal prompts and tool output out.
const publicFeed = (turn: SessionTurn): AgentFeed => {
  const items: AgentFeed["items"][number][] = []
  for (const item of turn.items) {
    if (item.kind === "agent-message")
      items.push({ id: item.id, kind: "message", text: message(item.text) })
    if (item.kind === "command")
      items.push({
        id: item.id,
        kind: "command",
        text: item.logicalCommand ?? item.command,
        status: item.status,
      })
  }
  return { status: "ready", items }
}

export const useAgentFeed = (target: Target, active: boolean) => {
  const jobs = useAgentJobs(target)
  const [feed, setFeed] = useState<AgentFeed>({ status: "loading", items: [] })
  useEffect(() => {
    if (!active) return
    const watch = jobs.inspect(target.jobId, target.agentId).pipe(
      Effect.match({
        onSuccess: publicFeed,
        onFailure: (): AgentFeed => ({ status: "unavailable", items: [] }),
      }),
      Effect.tap((next) =>
        Effect.sync(() => {
          setFeed((previous) =>
            next.status === "unavailable" && previous.status === "ready"
              ? { ...next, items: previous.items }
              : next,
          )
        }),
      ),
      Effect.repeat(Schedule.spaced("1500 millis")),
    )
    const fiber = Effect.runFork(watch)
    return () => {
      Effect.runFork(Fiber.interrupt(fiber))
    }
  }, [active, jobs, target])
  return feed
}
