import { Effect } from "effect"

import { refinementControls } from "../refinement/convert.ts"
import { acceptsLaunch, approvalKey, type Board, launchPending } from "./board.ts"
import { edits, type dataSource, type State, type Prefs } from "./data.ts"
import type { monitor } from "./monitor.ts"
import { recoverLinks } from "./pending.ts"
import { explain } from "./preferences.ts"
import type { Command } from "./tracking.ts"

// During a launch, the approval of a ticket that is not part of it can still change.
const policies = ({ view, patch }: State): Pick<Board, "setApproval"> => ({
  setApproval: (ticket, choice) => {
    const current = view.get()
    const locked = !acceptsLaunch(current) || launchPending(current, ticket.id)
    if (locked || !current.tickets.includes(ticket)) return
    const approvals = new Map(current.approvals)
    const key = approvalKey(current.source, ticket)
    if (choice === null) approvals.delete(key)
    else approvals.set(key, choice)
    patch({ approvals })
  },
})
type Action = ReturnType<typeof monitor>["action"]

const withdrawn = " Les lancements demandés ensuite ont été retirés. Relancez-les après correction."

// A launch requested during another one waits its turn, in request order. Each request reads the
// tickets and their approval when it starts. A failure withdraws the requests that follow, so a
// refused repository access is never asked again without a new click.
const launcher = (state: State, data: Controls["data"], action: Action) => {
  const { view, patch, run, enqueue } = state
  let round = 0
  const launch = (ids: readonly string[], expected: number) =>
    Effect.suspend(() => {
      if (expected !== round) return Effect.void
      const queued = (view.get().queued ?? []).filter((id) => !ids.includes(id))
      patch({ launching: ids, queued })
      return data.check.pipe(
        Effect.andThen(action(ids, "start")),
        Effect.andThen(data.library()),
        Effect.asVoid,
        Effect.mapError((error) => {
          round++
          const pending = (view.get().queued ?? []).length > 0
          patch({ queued: [] })
          return pending ? explain(error) + withdrawn : error
        }),
      )
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          patch({ launching: [] })
        }),
      ),
    )
  return (ids: readonly string[]) => {
    const current = view.get()
    if (!current.busy) {
      patch({ launching: ids })
      run(launch(ids, round))
      return
    }
    if (!acceptsLaunch(current)) return
    const fresh = ids.filter((id) => !launchPending(current, id))
    if (fresh.length === 0) return
    patch({ queued: [...(current.queued ?? []), ...fresh] })
    enqueue(launch(fresh, round))
  }
}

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

const recover =
  (
    state: State,
    data: Controls["data"],
    load: Command,
    changed: () => void,
  ): NonNullable<Board["resolveSave"]> =>
  (ticket) => {
    state.run(
      data.check.pipe(
        Effect.andThen(recoverLinks(data.reader.db, state.view.get(), ticket)),
        Effect.andThen(load),
        Effect.tap(() => Effect.sync(changed)),
      ),
    )
  }
const executor = (state: State, data: Controls["data"], action: Action) => {
  const launch = launcher(state, data, action)
  return (...args: Parameters<Action>) => {
    if (args[1] === "start") {
      launch(args[0])
      return
    }
    state.run(
      data.check.pipe(
        Effect.andThen(action(...args)),
        Effect.andThen(data.library()),
        Effect.asVoid,
      ),
    )
  }
}

export const controls = (input: Controls): Board => {
  const { state, data, prefs, monitorState, load, changed, protect, insert } = input
  const { view, patch, run } = state
  const execute = executor(state, data, monitorState.action)
  return {
    view,
    storage: data.reader.db,
    resolveSave: recover(state, data, load, changed),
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
    ...policies(state),
    explore: monitorState.explore,
    ...refinementControls(state, data, changed),
    protect: () => {
      run(protect)
    },
    startBatch: (ids) => {
      execute(ids, "start")
    },
    act: (id, ...args) => {
      // Keep the user-confirmed target when the next coordination turn replaces the reply.
      if (args[0] === "start" && !view.get().busy) patch({ selected: id })
      execute([id], ...args)
    },
    insertNeed: (text) => {
      run(insert(text))
    },
    insertSummary: () => {
      run(insert(view.get().summary))
    },
  }
}
