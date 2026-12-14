import {
  Notifications,
  type Readable,
  Sessions,
  type SessionStatus,
  type SessionThread,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect, Schedule } from "effect"

import { sameAttempt, type Target, targetOf } from "../agent/target.ts"
import type { Board, TrackingView } from "./board.ts"

type Flag = Extract<SessionStatus, { type: "active" }>["activeFlags"][number]
type Request = { target: Target; flags: readonly Flag[]; uncertain: boolean }
type View = Board["view"]
export type NativeBoard = Board & { readonly nativeRequests?: Readable<readonly Request[]> }

export const requestLabel = (flags: readonly Flag[]) => {
  if (flags.length === 2) return "Saisie et autorisation requises"
  return flags.includes("waitingOnApproval") ? "Autorisation requise" : "Saisie requise"
}

const flagsOf = (status: SessionStatus) => {
  const flags: readonly Flag[] = ["waitingOnUserInput", "waitingOnApproval"]
  return status.type === "active" ? flags.filter((flag) => status.activeFlags.includes(flag)) : []
}

export const currentAttempt = (view: TrackingView, target: Target) =>
  sameAttempt(targetOf(view, target.chatId, target.ticketId, target.missionId), target)

const targets = (view: TrackingView, chatId: string) => {
  const active = new Map<string, Target>()
  for (const row of view.progress) {
    if (row.state !== "active" && row.state !== "waiting") continue
    const missions = row.missions?.filter((mission) => mission.state === "active") ?? []
    const ids: (string | undefined)[] = missions.map((mission) => mission.id)
    if (row.state === "active") ids.push(undefined)
    for (const id of ids) {
      const target = targetOf(view, chatId, row.id, id)
      if (target) active.set(target.agentId, target)
    }
  }
  return active
}

const directChild = (target: Target, child: SessionThread) =>
  child.id === target.agentId &&
  child.parentThreadId === target.chatId &&
  child.forkedFromId === null &&
  (child.attachedToThreadId ?? null) === null &&
  (child.projectId ?? target.projectId) === target.projectId

const createRequests = () => writable<readonly Request[]>([])
type Requests = ReturnType<typeof createRequests>

const reporter =
  (requests: Requests, notices: Notifications["Service"]) =>
  (target: Target, status?: SessionStatus) => {
    const rows = requests.get()
    const previous = rows.find((row) => sameAttempt(row.target, target))
    const flags = status ? flagsOf(status) : (previous?.flags ?? [])
    const uncertain = status === undefined
    if (!previous && flags.length === 0) return
    const added = flags.filter((flag) => previous?.flags.includes(flag) !== true)
    if (
      previous &&
      added.length === 0 &&
      flags.length === previous.flags.length &&
      previous.uncertain === uncertain
    )
      return
    const others = rows.filter((row) => row !== previous)
    if (flags.length > 0) others.push({ target, flags, uncertain })
    requests.set(others)
    if (added.length > 0) {
      Effect.runFork(
        notices.show({
          tone: "warning",
          title: requestLabel(added),
          description:
            target.title +
            " · " +
            target.phase +
            " — Ouvrez Suivi pour consulter la demande dans Codex.",
        }),
      )
    }
  }

type Observation = {
  target: Target
  verified: boolean
  latest?: { status: SessionStatus }
  reading: boolean
}

const observation = (target: Target): Observation => ({ target, verified: false, reading: false })

const observe = (
  sessions: Sessions["Service"],
  requests: Requests,
  notices: Notifications["Service"],
) => {
  const children = new Map<string, Observation>()
  const report = reporter(requests, notices)
  const update = (child: Observation, status: SessionStatus) => {
    child.latest = { status }
    if (child.verified) report(child.target, status)
  }
  const read = (child: Observation) =>
    Effect.gen(function* () {
      if (child.reading) return
      child.reading = true
      const before = child.latest
      const { target } = child
      const thread = yield* sessions.read(target.agentId).pipe(Effect.orElseSucceed(() => null))
      child.reading = false
      if (children.get(target.agentId) !== child) return
      if (!thread) {
        if (before === child.latest) report(target)
        return
      }
      child.verified = directChild(target, thread)
      // A status observed during read takes precedence over the possibly older snapshot.
      report(
        target,
        child.verified
          ? before === child.latest
            ? thread.status
            : child.latest?.status
          : { type: "idle" },
      )
    })
  return { children, update, read }
}

export const watchNativeRequests = (view: View, chatId: string) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const requests = createRequests()
    const { children, update, read } = observe(sessions, requests, yield* Notifications)
    const scope = yield* Effect.scope
    const run = Effect.runForkWith(yield* Effect.context())
    const refresh = (child: Observation) => run(read(child).pipe(Effect.forkIn(scope)))
    yield* sessions.onEvent((event) => {
      const child = children.get(event.threadId)
      if (!child) return
      if (event.kind === "status") update(child, event.status)
      if (["turn-completed", "unarchived", "started"].includes(event.kind)) refresh(child)
      if (event.kind === "archived" || event.kind === "deleted" || event.kind === "closed") {
        // Detach pending reads and require a fresh identity check before trusting more events.
        children.set(event.threadId, observation(child.target))
        update(child, { type: "idle" })
      }
    })
    const sync = () => {
      const active = targets(view.get(), chatId)
      for (const [id, child] of children) {
        if (!sameAttempt(active.get(id), child.target)) children.delete(id)
      }
      const rows = requests.get()
      const kept = rows.filter(({ target }) => sameAttempt(active.get(target.agentId), target))
      if (kept.length !== rows.length) requests.set(kept)
      for (const [id, target] of active) {
        if (children.has(id)) continue
        const child = observation(target)
        children.set(id, child)
        refresh(child)
      }
    }
    const unsubscribe = view.subscribe(sync)
    yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
    sync()
    // Recover a missed transition without reading transcripts or replaying an action.
    yield* Effect.sleep("15 seconds").pipe(
      Effect.andThen(() =>
        Effect.forEach([...children.values()], read, { concurrency: 3, discard: true }),
      ),
      Effect.repeat(Schedule.forever),
      Effect.forkScoped,
    )
    return requests
  })
