import { provide, Storage, Trackers, Worktrees } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeStorage } from "./storage.ts"
import { makeTrackers, type TrackerBridge } from "./trackers.ts"
import { makeWorktrees } from "./worktrees.ts"

export const publishProjectServices = (bridge: TrackerBridge | undefined) =>
  Effect.gen(function* () {
    const worktrees = makeWorktrees(bridge)
    yield* provide(Storage, makeStorage(bridge))
    yield* provide(Trackers, makeTrackers(bridge))
    yield* provide(Worktrees, worktrees)
    return worktrees
  })
