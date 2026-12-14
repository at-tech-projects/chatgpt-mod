/** Fixed request of a coordination turn. The guarded route sends it as a tool output. */
export const AGENT_PROVISION_PROMPT =
  'Call spawn_agent exactly once to create exactly one child. Pass only the "message" field. Omit fork_context and all optional arguments. ' +
  'Give the child this exact message: "Reply READY only. Do not use any tools or do any work." ' +
  "Use no other tools. End your turn immediately after creation. Do not wait for the child. " +
  "Never answer, quote or summarize a subagent_notification. End the turn with exactly ✓."

/** Earlier fixed requests. Recognized in history only, never sent again. */
export const PREVIOUS_AGENT_PROVISION_PROMPTS: readonly string[] = [
  'Call spawn_agent exactly once to create exactly one child. Pass only the "message" field. Omit fork_context and all optional arguments. ' +
    'Give the child this exact message: "Reply READY only. Do not use any tools or do any work." ' +
    "Use no other tools. End your turn immediately after creation. Do not wait for the child. " +
    "Never answer, quote or summarize a subagent_notification. Write no text in this turn.",
  'Call spawn_agent exactly once to create exactly one child. Pass only the "message" field. Omit fork_context and all optional arguments. ' +
    'Give the child this exact message: "Reply READY only. Do not use any tools or do any work." ' +
    "Use no other tools. End your turn immediately after creation. Do not wait for the child.",
]
