import { Semaphore } from "effect"

import type { BridgeRunner } from "./electron.ts"
import { installPanelBridge } from "./native-bridge.ts"
import { installSettingsBridge, installStorageBridge } from "./persistence/bridge.ts"
import { installRepositoryAccessBridge } from "./projects/repository-access.ts"
import { installTrackerBridge, type TrackerBackend } from "./trackers/bridge.ts"
import { installWorktreeBridge, type WorktreeBackend } from "./worktrees/bridge.ts"

/** Mount the main-process IPC capabilities on the renderer bridge (ADR 0010). */
export const installBridge = (
  configFile: string,
  run: BridgeRunner,
  trackers?: TrackerBackend,
  worktrees?: WorktreeBackend,
) => {
  installTrackerBridge(configFile, run, trackers)
  installStorageBridge(configFile, run)
  const configWrites = Semaphore.makeUnsafe(1)
  installWorktreeBridge(configFile, run, worktrees)
  installRepositoryAccessBridge(configFile, configWrites, run)
  installSettingsBridge(configFile, configWrites, run)
  installPanelBridge(run)
}
