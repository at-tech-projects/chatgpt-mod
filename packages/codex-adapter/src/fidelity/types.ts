import type { PropertySet } from "./measure.ts"

/** Screen where a reference element of the app can be measured. */
export type Scene = "home" | "menu" | "settings" | "tooltip"

/** Kit compositions rendered next to the reference (fidelity/samples.tsx). */
export type SampleName =
  | "settings-row"
  | "switch"
  | "select"
  | "search"
  | "menu"
  | "list-row"
  | "section-header"
  | "tooltip"

/** One measured element: "" = the reference (or sample root) itself, else a selector inside. */
export interface FidelityPart {
  readonly name: string
  readonly codex: string
  readonly kit: string
  readonly properties: PropertySet
}

/** An element of the app and the kit sample that reproduces it (build profile data). */
export interface FidelityReference {
  readonly id: string
  readonly scene: Scene
  /** First visible match is the reference; on "menu" and "tooltip" it is searched after opening. */
  readonly codex: string
  readonly sample: SampleName
  readonly parts: ReadonlyArray<FidelityPart>
}

export interface FidelityProfile {
  /** A native popover menu trigger (command="toggle-popover") opened for the "menu" scene. */
  readonly menuTrigger: string
  readonly references: ReadonlyArray<FidelityReference>
}
