import { AGENT_PROVISION_PROMPT, PREVIOUS_AGENT_PROVISION_PROMPTS } from "@chatgpt-mod/sdk"
import { Schema } from "effect"

const dispatch = { name: "codex_mod_dispatch", namespace: null, output: AGENT_PROVISION_PROMPT }
// Receipts and recovery read older turns too. Only the current text is ever sent.
export const isDispatch = Schema.is(
  Schema.Struct({
    type: Schema.Literal("functionCallOutput"),
    name: Schema.Literal(dispatch.name),
    namespace: Schema.Null,
    output: Schema.Literals([dispatch.output, ...PREVIOUS_AGENT_PROVISION_PROMPTS]),
  }),
)

// Only provisioning supplies this input. A read-only child can receive the same text as user input.
export const dispatchInput = { input: [], toolOutput: { ...dispatch, retain: false } }
