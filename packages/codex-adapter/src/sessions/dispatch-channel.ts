import type { AppServer, SessionThread } from "@chatgpt-mod/sdk"
import { Context, Effect, Schema } from "effect"

type Server = AppServer["Service"]

/** How a coordination turn carries the agent request besides its turn instructions. */
export type DispatchChannel = "output" | "instructions"

// Codex's built-in provider. Without openai_base_url it reaches the ChatGPT or OpenAI backend,
// which accepts the dispatch tool output without call_id.
const builtIn = "openai"

const ProviderConfig = Schema.Struct({
  config: Schema.Struct({ openai_base_url: Schema.optionalKey(Schema.NullOr(Schema.String)) }),
})
const decodeConfig = Schema.decodeUnknownEffect(ProviderConfig)

/**
 * The channel of the first attempt, from the thread's provider. Only the built-in provider with
 * no openai_base_url in the effective configuration of the thread's folder sends the tool output.
 * Any other provider, a proxy behind openai_base_url (opencodex), a missing provider or an
 * unreadable configuration gets the request through the turn instructions alone. That channel
 * works with every provider and never leaves a rejected tool output to remove from the history.
 */
export const providerChannel = (
  server: Server,
  thread: SessionThread,
): Effect.Effect<DispatchChannel> =>
  thread.modelProvider === builtIn
    ? server.request("config/read", { cwd: thread.cwd, includeLayers: false }).pipe(
        Effect.flatMap(decodeConfig),
        Effect.map(({ config }): DispatchChannel =>
          (config.openai_base_url ?? "").trim() === "" ? "output" : "instructions",
        ),
        Effect.orElseSucceed((): DispatchChannel => "instructions"),
      )
    : Effect.succeed("instructions")

/** The channel rule. Tests on the real CLI replace it to reach the built-in provider's path. */
export const ChooseChannel = Context.Reference<typeof providerChannel>(
  "codex-adapter/ChooseChannel",
  { defaultValue: () => providerChannel },
)
