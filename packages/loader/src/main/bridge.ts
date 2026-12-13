import type { BridgeRunner } from "./electron/bridge.ts"
import { installPanelBridge } from "./electron/native.ts"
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
  installWorktreeBridge(configFile, run, worktrees)
  installRepositoryAccessBridge(configFile, run)
  installSettingsBridge(configFile, run)
  installPanelBridge(run)
}
