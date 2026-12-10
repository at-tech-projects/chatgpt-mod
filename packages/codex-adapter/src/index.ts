/**
 * Internal: everything that depends on how the Codex app is built (DOM structure, attributes,
 * later IPC channels and network). Plugins must not import this package (docs/adr/0006).
 */
export { codexAdapter } from "./plugin.ts"
export { diagnoseAnchors } from "./slots.ts"
