import {
  openStorage,
  Sessions,
  type SessionThread,
  type TrackerSource,
  watchCompaction,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect, Equal } from "effect"

import { type Board, canDelegate, type TrackingView } from "./board.ts"
import { type Conversion, saveCheckpoint } from "./checkpoint-data.ts"
import type { createBoard } from "./tracking.ts"

type Phase = "unavailable" | "idle" | "queued" | "pending" | "confirmed" | "failed"
interface Request {
  readonly source: TrackerSource
  readonly conversion?: Conversion
}
interface Control {
  readonly phase: ReturnType<typeof writable<Phase>>
  request?: (request: Request) => void
}
// The hub wraps the same board for navigation. Its readable remains stable.
const channels = new WeakMap<Board["view"], Control>()
export const compactionControl = (board: Pick<Board, "view">): Control => {
  const existing = channels.get(board.view)
  if (existing) return existing
  const control = { phase: writable<Phase>("unavailable") }
  channels.set(board.view, control)
  return control
}

export const conversionConfirmed = (
  board: Pick<Board, "view">,
  source: TrackerSource,
  ticketIds: readonly string[],
  id: string,
) => {
  if (ticketIds.length > 0)
    compactionControl(board).request?.({ source, conversion: { id, ticketIds } })
}

type Monitor = Effect.Success<ReturnType<typeof createBoard>>
type Controller = Effect.Success<ReturnType<typeof watchCompaction>>
interface Attempt {
  view: TrackingView
  request: Request | undefined
}

const matches = (view: TrackingView, request?: Request) =>
  request
    ? Equal.equals(view.source, request.source) &&
      view.compaction === (request.conversion ? "after-refinement" : "suggest")
    : view.compaction === "threshold"

const bind = (board: Board, control: Control, controller: Controller, attempt: Attempt) => {
  const sent = new Set<string>()
  const { phase } = control
  const reflect = () => {
    const status = controller.status.get()
    const conversion = attempt.request?.conversion
    if (status === "pending" && conversion) sent.add(conversion.id)
    if (status === "idle") {
      phase.set(phase.get() === "queued" ? "failed" : "idle")
      attempt.request = undefined
    } else phase.set(status)
  }
  const dispatch = () => {
    const view = board.view.get()
    const request = attempt.request
    if (!request || view.busy || controller.status.get() !== "idle") return
    if (
      view.error !== "" ||
      !matches(view, request) ||
      !controller.request(request.conversion?.id ?? "manual")
    ) {
      attempt.request = undefined
      phase.set("failed")
    }
  }
  control.request = (request) => {
    if (
      attempt.request ||
      controller.status.get() !== "idle" ||
      !matches(board.view.get(), request)
    )
      return
    if (request.conversion && sent.has(request.conversion.id)) return
    attempt.request = request
    phase.set("queued")
    dispatch()
  }
  reflect()
  const unsubscribe = controller.status.subscribe(reflect)
  const unwatch = board.view.subscribe(dispatch)
  return () => {
    unwatch()
    unsubscribe()
    delete control.request
    phase.set("unavailable")
  }
}

const rootFor = (thread: SessionThread, projectId: string) =>
  thread.parentThreadId === null && (thread.projectId ?? thread.cwd) === projectId

const protect =
  (monitor: Monitor, sessions: Sessions["Service"], chatId: string, attempt: Attempt) =>
  (thread: SessionThread, stage: "save" | "compact", explicit: boolean) =>
    Effect.gen(function* () {
      if (stage === "save") attempt.view = monitor.board.view.get()
      const { view, request } = attempt
      const control = view.protectedSession
      const ready = () => !view.busy && view.error === "" && monitor.board.view.get() === view
      if (
        explicit !== (request !== undefined) ||
        !matches(view, request) ||
        !rootFor(thread, monitor.location.projectId) ||
        control?.chatId !== chatId ||
        !canDelegate(control) ||
        !ready()
      )
        return false
      const proof = yield* sessions.protection(chatId)
      return proof.chatId === chatId && proof.status === control.status && ready()
    })

export const watch = (monitor: Monitor, chatId: string) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const { projectId } = monitor.location
    const storage = yield* openStorage({ projectId, chatId })
    const project = yield* openStorage({ projectId, chatId: null })
    const attempt: Attempt = { view: monitor.board.view.get(), request: undefined }
    const control = compactionControl(monitor.board)
    const controller = yield* watchCompaction({
      chatId,
      threshold: 0.75,
      rearmBelow: 0.55,
      guard: protect(monitor, sessions, chatId, attempt),
      save: (turnId) =>
        saveCheckpoint(attempt.view, storage, project, turnId, attempt.request?.conversion),
      resume: () =>
        Effect.sync(() => {
          if (control.phase.get() !== "pending") control.phase.set("confirmed")
          monitor.sync()
        }),
      onError: () =>
        Effect.sync(() => {
          if (control.phase.get() !== "pending") control.phase.set("failed")
        }),
    })
    const close = bind(monitor.board, control, controller, attempt)
    yield* Effect.addFinalizer(() => Effect.sync(close))
  })
