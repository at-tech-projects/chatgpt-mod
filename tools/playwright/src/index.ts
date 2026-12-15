/**
 * Playwright toolkit of the repository (docs/specs/desktop-testing.md, docs/adr/0042). The desktop
 * family drives the real patched copy: a disposable launch, a scripted model and plugin surfaces
 * resolved by the adapter.
 */
export { useDesktop } from "./desktop.ts"
export {
  type OpenedScene,
  type OpenSceneOptions,
  type SceneInfo,
  type SceneTheme,
  listScenes,
  openScene,
  sceneBrowser,
  scenesOrigin,
  scenesServer,
  selectsComponents,
} from "./components.ts"
export { hostStatus } from "./host.ts"
export { type DesktopOptions, type DesktopRun, type DesktopSession, startDesktop } from "./run.ts"
export { skipReason } from "./platform.ts"
export type { SurfaceTarget } from "./surface.ts"
export { type ModelReply, type ModelRequest, reply, rules } from "@chatgpt-mod/scripted-model"
