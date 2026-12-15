import { Effect } from "effect"
import type { ReactElement } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

import { THEMED_ATTRIBUTE } from "../theme/index.ts"
import type { ColorReader } from "./color.ts"
import { compare, type Difference, readProperties } from "./measure.ts"
import type { FidelityPart, Scene } from "./types.ts"

export interface PartResult {
  readonly part: string
  /** Which side has no such element, when one is missing. */
  readonly missing?: "codex" | "kit"
  readonly differences: ReadonlyArray<Difference>
}

export interface PairResult {
  readonly id: string
  readonly scene: Scene
  readonly theme: string
  readonly status: "match" | "drift" | "incomplete" | "no-reference"
  readonly parts: ReadonlyArray<PartResult>
}

const HOST_STYLE = "position:absolute;left:0;top:0;visibility:hidden;pointer-events:none"

/** First element of a selector list that is laid out (has a box). */
export const firstVisible = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].find((element) => element.getClientRects().length > 0)

const partOf = (root: Element, selector: string) =>
  selector === "" ? root : root.querySelector(selector)

const statusOf = (parts: ReadonlyArray<PartResult>): PairResult["status"] => {
  if (parts.some((part) => part.missing !== undefined)) return "incomplete"
  return parts.some((part) => part.differences.length > 0) ? "drift" : "match"
}

/**
 * Compares a kit sample with an element of the app. The app element is read first (rendering
 * the sample can light-dismiss the app's popovers), then the sample is rendered next to it
 * (same parent: same inherited values and theme variables), read, and removed. `prepare` runs
 * after rendering (opening a tooltip…).
 */
export const measurePair = (
  reference: Element,
  sample: ReactElement,
  parts: ReadonlyArray<FidelityPart>,
  read: ColorReader,
  prepare?: (host: Element) => void,
) =>
  Effect.gen(function* () {
    const codex = parts.map((part) => {
      const element = partOf(reference, part.codex)
      return element === null ? null : readProperties(element, part.properties, read)
    })
    const measured = yield* Effect.acquireUseRelease(
      Effect.sync(() => {
        const doc = reference.ownerDocument
        const host = doc.createElement("div")
        host.setAttribute(THEMED_ATTRIBUTE, "")
        host.setAttribute("style", HOST_STYLE)
        ;(reference.parentElement ?? doc.body).append(host)
        const root = createRoot(host)
        flushSync(() => {
          root.render(sample)
        })
        return { host, root }
      }),
      ({ host }) =>
        Effect.gen(function* () {
          // Static samples are ready after flushSync. Hidden windows throttle every timer.
          if (prepare !== undefined) {
            prepare(host)
            yield* Effect.sleep("60 millis")
          }
          return parts.map((part, index): PartResult => {
            const kit = host.querySelector(part.kit)
            const values = codex[index] ?? null
            if (values === null) return { part: part.name, missing: "codex", differences: [] }
            if (kit === null) return { part: part.name, missing: "kit", differences: [] }
            const differences = compare(values, readProperties(kit, part.properties, read), read)
            return { part: part.name, differences }
          })
        }),
      ({ host, root }) =>
        Effect.sync(() => {
          root.unmount()
          host.remove()
        }),
    )
    return { parts: measured, status: statusOf(measured) }
  })
