/**
 * Internal: everything that depends on how the Codex app is built (DOM structure, attributes,
 * IPC channels and the app-server traffic). Plugins must not import this package (docs/adr/0006).
 */
export { type AdapterEnvironment, makeCodexAdapter } from "./plugin.ts"
export { diagnoseAnchors } from "./page/slots.ts"
export { locateSurfaces } from "./surfaces/locate.ts"
export type { CoreBridge } from "./traffic/channel.ts"
