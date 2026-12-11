import {
  type ContextMenu,
  type MenuContribution,
  type MenuTarget,
  resolveContextMenu,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { DomWatcher } from "../dom.ts"
import type { BuildProfile, MenuPath } from "../profiles.ts"
import type { CoreBridge } from "../traffic.ts"
import { makePngIcons } from "./icons.ts"
import { interceptPageMenus, type MenuEntries, prepareMainMenus } from "./native.ts"
import { injectReactMenus, SECTION_ATTRIBUTE } from "./react-menu.tsx"
import { trackTriggers } from "./trigger.ts"

const SUPPORTED = { _tag: "Supported" } as const

const reason = (path: MenuPath) =>
  path === "react" ? "no menu rendered by the page" : "the chatgpt-mod preload is not loaded"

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
