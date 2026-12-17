/**
 * Playwright toolkit of the repository (docs/specs/desktop-testing.md, docs/adr/0042). The desktop
 * family drives the real patched copy: a disposable launch, a scripted model and plugin surfaces
 * resolved by the adapter. The component family opens the scenes of tools/visual.
 */
export { useDesktop } from "./desktop.ts"
export { type DesktopOptions, type DesktopRun, type DesktopSession, startDesktop } from "./run.ts"
export type { SurfaceTarget } from "./surface.ts"
export {
  type ModelReply,
  type ModelRequest,
  reply,
  rules,
  ScriptedModelError,
} from "@chatgpt-mod/scripted-model"
export {
  type OpenedScene,
  type OpenSceneOptions,
  type SceneInfo,
  type SceneTheme,
  listScenes,
  openScene,
} from "./components.ts"
// Read by the root playwright.config.ts only (docs/specs/playwright-components.md).
export { sceneBrowser, scenesOrigin, scenesServer, selectsComponents } from "./components.ts"
export { reviewBounds } from "./bounds.ts"
export { componentKey, isolatedCapture } from "./isolated.ts"
