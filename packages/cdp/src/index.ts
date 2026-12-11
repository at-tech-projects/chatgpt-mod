/**
 * Minimal Chrome DevTools Protocol client (Effect): page targets on a remote debugging port,
 * one WebSocket session per page, evaluation and captures. Shared by the devtools CLI, the
 * patcher's `doctor` and the visual regression suite.
 */
export { CdpError } from "./session.ts"
export { evaluate, reloadPages, screenshot } from "./page.ts"
