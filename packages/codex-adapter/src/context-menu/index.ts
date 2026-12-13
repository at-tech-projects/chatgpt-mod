import {
  type ContextMenu,
  type MenuContribution,
  type MenuTarget,
  resolveContextMenu,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { DomWatcher } from "../page/dom.ts"
import type { BuildProfile, MenuPath } from "../profiles.ts"
import type { CoreBridge } from "../traffic/channel.ts"
import { makePngIcons } from "./icons.ts"
import { interceptPageMenus, type MenuEntries, prepareMainMenus } from "./native.ts"
import { injectReactMenus, SECTION_ATTRIBUTE } from "./react-menu.tsx"
import { trackTriggers, type Triggers } from "./trigger.ts"

const SUPPORTED = { _tag: "Supported" } as const

const reason = (path: MenuPath) =>
  path === "react" ? "no menu rendered by the page" : "the chatgpt-mod preload is not loaded"

/**
 * The page opens its menu while handling the click: look right after it, then once more for
 * menus opened on release, instead of waiting for the next frame (none while occluded).
 */
const refreshOnTrigger = (triggers: Triggers, menus: MenuEntries, refresh: () => void) =>
  Effect.gen(function* () {
    const runFork = Effect.runForkWith(yield* Effect.context())
    triggers.listen(() => {
      if (!menus.active()) return
      runFork(
        Effect.forEach(["0 millis", "120 millis"] as const, (delay) =>
          Effect.sleep(delay).pipe(Effect.andThen(Effect.sync(refresh))),
        ),
      )
    })
  })

/**
 * Context menus of the window (docs/adr/0020): one registry of plugin entries, shown in the
 * three kinds of menus a build has (rendered by the page, native built by the page, native built
 * by the main process). Which kind serves which target is in the build profile.
 */
export const makeContextMenu = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  bridge: CoreBridge | undefined,
) =>
  Effect.gen(function* () {
    const view = doc.defaultView ?? window
    const contributions = new Set<MenuContribution>()
    const menus: MenuEntries = {
      active: () => contributions.size > 0,
      entriesFor: (targets: ReadonlyArray<MenuTarget>) =>
        resolveContextMenu([...contributions], targets),
    }
    const triggers = yield* trackTriggers(doc, profile)
    const react = yield* injectReactMenus(doc, profile, watcher, triggers, menus)
    yield* refreshOnTrigger(triggers, menus, react.refresh)
    const page =
      bridge === undefined
        ? false
        : yield* interceptPageMenus(view, profile, bridge, triggers, menus)
    if (bridge !== undefined) {
      yield* prepareMainMenus(view, bridge, triggers, menus, makePngIcons(doc))
    }
    const available: Readonly<Record<MenuPath, boolean>> = {
      react: true,
      page,
      main: bridge !== undefined,
    }
    const register = (contribution: MenuContribution) =>
      Effect.acquireRelease(
        Effect.sync(() => contributions.add(contribution)),
        () => Effect.sync(() => contributions.delete(contribution)),
      ).pipe(Effect.as(SUPPORTED))
    const add: ContextMenu["Service"]["add"] = (contribution) => {
      const paths = contribution.kinds.flatMap((kind) => profile.menus.paths[kind])
      if (paths.some((path) => available[path])) return register(contribution)
      const missing = [...new Set(paths)].map(reason).join("; ")
      return Effect.succeed({ _tag: "Unsupported", reason: missing })
    }
    return {
      service: { add } satisfies ContextMenu["Service"],
      available,
      /** Conformance: does this menu content hold a plugin section? */
      hasSection: (content: Element) => content.querySelector(`[${SECTION_ATTRIBUTE}]`) !== null,
      refresh: react.refresh,
    }
  })
