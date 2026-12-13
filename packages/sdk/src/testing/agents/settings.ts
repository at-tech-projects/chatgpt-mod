import { Effect } from "effect"

import {
  type AgentSettings,
  type AgentSettingsPatch,
  type AgentState,
  type ModelInfo,
  writable,
} from "../../index.ts"

/** Agent settings double: `updates` records what plugins asked for, applied to the state. */
export const fakeAgentSettings = () => {
  const current = writable<AgentState>({ chatId: null, settings: null })
  const models = writable<ReadonlyArray<ModelInfo>>([])
  const updates: Array<AgentSettingsPatch> = []
  const service: AgentSettings["Service"] = {
    current,
    models,
    update: (patch) =>
      Effect.sync(() => {
        updates.push(patch)
        const state = current.get()
        if (state.settings !== null)
          current.set({ ...state, settings: { ...state.settings, ...patch } })
      }),
  }
  return { service, current, models, updates }
}
