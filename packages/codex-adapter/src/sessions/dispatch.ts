import { AGENT_PROVISION_PROMPT } from "@chatgpt-mod/sdk"
import { Schema } from "effect"

const dispatch = { name: "codex_mod_dispatch", namespace: null, output: AGENT_PROVISION_PROMPT }
export const isDispatch = Schema.is(
  Schema.Struct({
    type: Schema.Literal("functionCallOutput"),
    name: Schema.Literal(dispatch.name),
    namespace: Schema.Null,
    output: Schema.Literal(dispatch.output),
  }),
)

// Only provisioning supplies this input. A read-only child can receive the same text as user input.
export const dispatchInput = { input: [], toolOutput: { ...dispatch, retain: false } }
