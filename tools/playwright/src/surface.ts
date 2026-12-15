import { HOST_GLOBAL } from "@chatgpt-mod/protocol"
import { parseSurfaceTarget, type SurfaceTarget } from "@chatgpt-mod/shared"
import { selectors } from "@playwright/test"

/** Name of the Playwright selector engine: page.locator("surface=anchor:new-chat.setup"). */
const SURFACE_ENGINE = "surface"

/** What the engine reads of the node Playwright searches under. */
interface SearchRoot {
  readonly ownerDocument: { readonly documentElement: unknown } | null
  readonly contains: (other: Element) => boolean
}

/**
 * The engine, built in the page from the source text of this function: its body uses nothing
 * from this module. It never knows a selector: the host resolves the target with the adapter
 * profile of the build (docs/adr/0006, docs/specs/desktop-testing.md). Before the loader has
 * booted there is no host and the locator keeps waiting. A host without locate comes from an
 * older loader: the search fails at once with what to do.
 */
export const surfaceEngine = (hostName: string) => ({
  queryAll(root: SearchRoot, target: string): ReadonlyArray<Element> {
    const host: unknown = Reflect.get(globalThis, hostName)
    if (typeof host !== "object" || host === null) return []
    const locate: unknown = Reflect.get(host, "locate")
    if (typeof locate !== "function")
      throw new Error("host without locate: the loader in dist/ is older, run bun run build")
    const result: unknown = Reflect.apply(locate, host, [target])
    // locate returns elements of the page.
    const found = (Array.isArray(result) ? result : []).filter(
      (value): value is Element => typeof value === "object" && value !== null,
    )
    const whole = root.ownerDocument === null || root === root.ownerDocument.documentElement
    return whole ? found : found.filter((element) => root.contains(element))
  },
  query(root: SearchRoot, target: string): Element | null {
    return this.queryAll(root, target)[0] ?? null
  },
})

let registered: Promise<void> | undefined

/** Registers the engine once per process, before any connection (Playwright requirement). */
export const registerSurfaceEngine = () => {
  registered ??= selectors.register(SURFACE_ENGINE, {
    content: "(" + surfaceEngine.toString() + ")(" + JSON.stringify(HOST_GLOBAL) + ")",
  })
  return registered
}

/** The Playwright selector of a surface target, after validating its grammar. */
export const surfaceSelector = (target: string) => {
  if (parseSurfaceTarget(target) === undefined)
    throw new Error("invalid surface target: " + target + " (expected <kind>:<id>)")
  return SURFACE_ENGINE + "=" + target
}

export type { SurfaceTarget }
