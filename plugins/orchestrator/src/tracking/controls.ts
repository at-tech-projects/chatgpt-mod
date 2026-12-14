import { Effect } from "effect"

import { refinementControls } from "../refinement/convert.ts"
import { approvalKey, type Board } from "./board.ts"
import { edits, type dataSource, type State, type Prefs } from "./data.ts"
import type { monitor } from "./monitor.ts"
import { recoverLinks } from "./pending.ts"
import type { Command } from "./tracking.ts"

const policies = ({ view, patch }: State): Pick<Board, "setApproval"> => ({
  setApproval: (ticket, choice) => {
    const current = view.get()
    if (current.busy || !current.tickets.includes(ticket)) return
    const approvals = new Map(current.approvals)
    const key = approvalKey(current.source, ticket)
    if (choice === null) approvals.delete(key)
    else approvals.set(key, choice)
    patch({ approvals })
  },
})
const beginAction =
  (state: State, action: ReturnType<typeof monitor>["action"]) =>
  (...args: Parameters<ReturnType<typeof monitor>["action"]>) => {
    const [ids, kind] = args
    if (kind !== "start") return action(...args)
    return Effect.sync(() => {
      state.patch({ launching: ids })
    }).pipe(
      Effect.andThen(action(...args)),
      Effect.ensuring(
        Effect.sync(() => {
          state.patch({ launching: [] })
        }),
      ),
    )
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
export const controls = (input: Controls): Board => {
  const { state, data, prefs, monitorState, load, changed, protect, insert } = input
  const { view, patch, run } = state
  const execute = (...args: Parameters<typeof monitorState.action>) => {
    run(
      data.check.pipe(
        Effect.andThen(beginAction(state, monitorState.action)(...args)),
        Effect.andThen(data.library()),
        Effect.asVoid,
      ),
    )
  }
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
