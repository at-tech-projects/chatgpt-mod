import { Context, Effect, Schema } from "effect"
import { useCallback } from "react"

import { useService } from "../react/react-services.tsx"
import { type Readable, useReadable } from "../reactivity/readable.ts"

/** Agent settings of a chat, as Codex names them in its pickers. */
export interface AgentSettingsValue {
  readonly model: string | null
  /** Reasoning effort ("low", "medium", "high"…). */
  readonly effort: string | null
  /** Speed / service tier ("fast", …); null is the standard speed. */
  readonly speed: string | null
  /** When Codex asks before acting ("on-request", "never"…). */
  readonly approval: string | null
  /** Sandbox mode ("workspace-write", "danger-full-access"…). */
  readonly sandbox: string | null
}

export interface ModelInfo {
  readonly id: string
  readonly name: string
  readonly efforts: ReadonlyArray<string>
  readonly defaultEffort: string | null
  readonly speeds: ReadonlyArray<string>
}

export interface AgentState {
  readonly chatId: string | null
  /** null while unknown (new chat, not loaded yet). */
  readonly settings: AgentSettingsValue | null
}

export type AgentSettingsPatch = Partial<Pick<AgentSettingsValue, "model" | "effort" | "speed">>

export class AgentSettingsError extends Schema.TaggedError<
  AgentSettingsError,
  { readonly brand: unique symbol }
>()("AgentSettingsError", { message: Schema.String }) {}

/** Model, effort, speed and permissions of the chat on screen. */
export class AgentSettings extends Context.Service<
  AgentSettings,
  {
    readonly current: Readable<AgentState>
    readonly models: Readable<ReadonlyArray<ModelInfo>>
    /** Changes the settings of the chat on screen for its next turns. */
    readonly update: (patch: AgentSettingsPatch) => Effect.Effect<void, AgentSettingsError>
  }
>()("@chatgpt-mod/sdk/AgentSettings") {}

/** Agent settings of the chat on screen and the models available (inject `AgentSettings`). */
export const useAgentSettings = () => {
  const service = useService(AgentSettings)
  const current = useReadable(service.current)
  const models = useReadable(service.models)
  const update = useCallback(
    (patch: AgentSettingsPatch) => Effect.runPromise(Effect.result(service.update(patch))),
    [service],
  )
  return { ...current, models, update }
}
