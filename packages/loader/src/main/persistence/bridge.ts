import { BridgeChannels, SettingsWrite } from "@chatgpt-mod/protocol"
import { Effect, Schema, Semaphore } from "effect"

import { type BridgeRunner, broadcast, handleBridge } from "../electron.ts"
import { writeSetting } from "./config-store.ts"
import { makeStorageHandler } from "./storage.ts"

const decodeSetting = Schema.decodeUnknownEffect(SettingsWrite)

export const installStorageBridge = (configFile: string, run: BridgeRunner) => {
  const storage = makeStorageHandler(configFile)
  handleBridge(BridgeChannels.storage, (payload) => run(storage(payload)))
}

export const installSettingsBridge = (
  configFile: string,
  writes: Semaphore.Semaphore,
  run: BridgeRunner,
) => {
  handleBridge(BridgeChannels.settingsWrite, (payload) =>
    run(
      decodeSetting(payload).pipe(
        Effect.tap((write) => Semaphore.withPermit(writes)(writeSetting(configFile, write))),
        Effect.tap((write) =>
          Effect.sync(() => {
            broadcast(BridgeChannels.settingsChanged, write)
          }),
        ),
        Effect.asVoid,
      ),
    ),
  )
}
