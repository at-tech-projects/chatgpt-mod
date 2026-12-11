import { Effect } from "effect"

import { type AppRouter, routerAbove } from "./codex-react/fiber.ts"
import { addStyle } from "./dom.ts"
import type { BuildProfile } from "./profiles.ts"

export type Theme = "dark" | "light"

const FREEZE = "*, *::before, *::after { transition: none !important; animation: none !important; }"

/** Polls every 250 ms until `ready` holds, for at most `polls` times. */
const until = (ready: () => boolean, polls: number) =>
  Effect.gen(function* () {
    for (let poll = 0; poll < polls && !ready(); poll += 1) yield* Effect.sleep("250 millis")
  })

/** The app in one theme until the scope closes (data-theme on <html>, not persisted). */
const withTheme = (doc: Document, value: Theme) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const root = doc.documentElement.dataset
      const previous = root["theme"]
      root["theme"] = value
      return previous
    }),
    (previous) =>
      Effect.sync(() => {
        const root = doc.documentElement.dataset
        if (previous === undefined) delete root["theme"]
        else root["theme"] = previous
      }),
  ).pipe(Effect.andThen(Effect.sleep("80 millis")))

const navigate = (router: () => AppRouter | undefined, path: string) =>
  Effect.gen(function* () {
    const found = router()
    if (found === undefined) return false
    if (!found.path().startsWith(path) || path === "/") {
      yield* Effect.promise(() => found.navigate(path))
    }
    yield* Effect.sleep("400 millis")
    return true
  })

/**
 * Drives the app between the screens the conformance and fidelity probes measure, with the
 * app's own router (found in its React contexts); never clicks anything that changes data.
 */
export const makeScenes = (doc: Document, profile: BuildProfile) => {
  const router = (): AppRouter | undefined => {
    const element = doc.querySelector(profile.react.contextElement)
    return element === null ? undefined : routerAbove(element)
  }
  const homeHasContent = () =>
    doc.querySelector(profile.composer.editor) !== null || profile.sidebarProjects(doc).length > 0
  return {
    router,
    /**
     * The app shell is rendered (its router exists) and home has content: right after a start
     * the core runs before the app renders. Bounded, so a build that breaks these selectors is
     * still reported by the checks.
     */
    ready: until(() => router() !== undefined, 240).pipe(
      Effect.andThen(until(homeHasContent, 80)),
      Effect.andThen(Effect.sleep("1 second")),
    ),
    home: navigate(router, profile.react.routes.home),
    /** Settings are loaded on demand: wait (bounded) for their navigation and panel. */
    settings: navigate(router, profile.react.routes.settings).pipe(
      Effect.tap(() =>
        until(
          () =>
            doc.querySelector(profile.settingsPage.nav) !== null &&
            doc.querySelector(profile.settingsPage.panel) !== null,
          40,
        ),
      ),
    ),
    theme: (value: Theme) => withTheme(doc, value),
    /** No transitions or animations while measuring (computed values are final). */
    freeze: addStyle(doc, FREEZE).pipe(Effect.asVoid),
  }
}

export type Scenes = ReturnType<typeof makeScenes>
