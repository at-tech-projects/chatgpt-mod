import type { MenuTarget } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { BuildProfile } from "../profiles.ts"

/** What the user pointed at when a menu was requested. */
interface Trigger {
  readonly targets: ReadonlyArray<MenuTarget>
  /** The DOM contextmenu event, still dispatching when the main path reads it. */
  readonly event: Event | null
  readonly at: number
}

/** A menu opens within this delay of the click that asked for it. */
const MAX_AGE_MS = 1500

export interface Triggers {
  /** The latest trigger, once: the next menu does not reuse it. */
  readonly take: () => Trigger | null
  /** Called after each trigger is recorded (a menu is about to open). */
  readonly listen: (listener: () => void) => void
}

const clock = (doc: Document) => doc.defaultView?.performance.now() ?? 0

/**
 * Records the targets under the pointer at each right click (and at each press on a row's
 * "more" button), in the capture phase: before the page opens its menu.
 */
export const trackTriggers = (doc: Document, profile: BuildProfile) =>
  Effect.gen(function* () {
    let last: Trigger | null = null
    let listener: (() => void) | null = null
    const record = (trigger: Trigger) => {
      last = trigger
      listener?.()
    }
    const onContextMenu = (event: Event) => {
      if (!(event.target instanceof Element)) return
      record({ targets: profile.menus.targets(event.target, doc), event, at: clock(doc) })
    }
    const onPointerDown = (event: Event) => {
      if (!(event.target instanceof Element)) return
      const targets = profile.menus.menuButton(event.target)
      if (targets !== null) record({ targets, event: null, at: clock(doc) })
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        doc.addEventListener("contextmenu", onContextMenu, true)
        doc.addEventListener("pointerdown", onPointerDown, true)
      }),
      () =>
        Effect.sync(() => {
          doc.removeEventListener("contextmenu", onContextMenu, true)
          doc.removeEventListener("pointerdown", onPointerDown, true)
        }),
    )
    const triggers: Triggers = {
      take: () => {
        const trigger = last
        last = null
        return trigger !== null && clock(doc) - trigger.at <= MAX_AGE_MS ? trigger : null
      },
      listen: (next) => {
        listener = next
      },
    }
    return triggers
  })
