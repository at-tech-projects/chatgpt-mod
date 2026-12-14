import { expect, test } from "bun:test"

import { AGENT_PROVISION_PROMPT, PREVIOUS_AGENT_PROVISION_PROMPTS } from "@chatgpt-mod/sdk"

import { dispatchInput, isDispatch } from "../../src/sessions/dispatch.ts"

const output = (text: string) => ({
  type: "functionCallOutput",
  name: "codex_mod_dispatch",
  namespace: null,
  output: text,
})

test("only the current fixed request is sent, earlier ones are still read as dispatches", () => {
  expect(dispatchInput.toolOutput.output).toBe(AGENT_PROVISION_PROMPT)
  expect(isDispatch(output(AGENT_PROVISION_PROMPT))).toBe(true)
  for (const previous of PREVIOUS_AGENT_PROVISION_PROMPTS)
    expect(isDispatch(output(previous))).toBe(true)
  expect(isDispatch(output("Call spawn_agent"))).toBe(false)
  expect(isDispatch({ ...output(AGENT_PROVISION_PROMPT), name: "other" })).toBe(false)
})
