import { HOST_GLOBAL } from "@chatgpt-mod/protocol"
import { parseSurfaceTarget, type SurfaceTarget } from "@chatgpt-mod/shared"
import { selectors } from "@playwright/test"

/** Name of the Playwright selector engine: page.locator("surface=anchor:new-chat.setup"). */
const SURFACE_ENGINE = "surface"

// The engine runs inside the page. It never knows a selector: the host resolves the target with
// the adapter profile of the build (docs/adr/0006, docs/specs/desktop-testing.md).
const engine = `({
  queryAll(root, target) {
    const host = globalThis[${JSON.stringify(HOST_GLOBAL)}]
    if (!host || typeof host.locate !== "function") return []
    const found = host.locate(target)
    return root === document || root === document.documentElement
      ? [...found]
      : found.filter((element) => root.contains(element))
  },
  query(root, target) {
    return this.queryAll(root, target)[0] ?? null
  },
})`

let registered: Promise<void> | undefined

/** Registers the engine once per process, before any connection (Playwright requirement). */
export const registerSurfaceEngine = () => {
  registered ??= selectors.register(SURFACE_ENGINE, { content: engine })
  return registered
}

/** The Playwright selector of a surface target, after validating its grammar. */
export const surfaceSelector = (target: string) => {
  if (parseSurfaceTarget(target) === undefined)
    throw new Error("invalid surface target: " + target + " (expected <kind>:<id>)")
  return SURFACE_ENGINE + "=" + target
}

export type { SurfaceTarget }
