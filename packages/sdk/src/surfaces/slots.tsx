import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect } from "effect"
import type { Scope } from "effect"
import { type ComponentType, createElement } from "react"

import { PluginBoundary, ServicesProvider } from "../react/react-services.tsx"
import type { Anchor } from "./anchors.ts"

export type MountResult =
  | { readonly _tag: "Mounted" }
  | { readonly _tag: "Unsupported"; readonly reason: string }

/** Props handed by the core to a mounted component, as declared by its anchor. */
export type AnchorProps = Readonly<Record<string, unknown>>

/** Plugin that owns a mounted component (the core lists and titles settings pages with its name). */
export interface Owner {
  readonly id: string
  readonly name: string
}

/** Renders React components on anchors; implemented by the core for each Codex build. */
export class Slots extends Context.Service<
  Slots,
  {
    readonly mount: (
      anchorId: string,
      component: ComponentType<AnchorProps>,
      owner: Owner,
    ) => Effect.Effect<MountResult, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/Slots") {}

/**
 * Wraps a plugin component so that it reads the plugin's services and cannot crash the app.
 * Must run in the plugin's setup (it captures the plugin's context).
 */
export const bindComponent = <Props extends object>(component: ComponentType<Props>) =>
  Effect.gen(function* () {
    const plugin = yield* PluginContext
    const services = yield* Effect.context()
    const Bound = (props: AnchorProps) => {
      // The core passes the props declared by the anchor or panel (single source of truth).
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const typed = props as Props
      return (
        <PluginBoundary plugin={plugin.id}>
          <ServicesProvider services={services}>{createElement(component, typed)}</ServicesProvider>
        </PluginBoundary>
      )
    }
    return { component: Bound, owner: { id: plugin.id, name: plugin.name } }
  })

/**
 * Mounts `component` on `anchor` until the plugin stops. The component can call useService,
 * useSetting and the other hooks with the services available to the plugin. On a Codex build
 * where the anchor is unknown, returns Unsupported and the plugin keeps running.
 */
export const mount = <Props extends object>(
  anchor: Anchor<Props>,
  component: ComponentType<Props>,
) =>
  Effect.gen(function* () {
    const slots = yield* Slots
    const bound = yield* bindComponent(component)
    return yield* slots.mount(anchor.id, bound.component, bound.owner)
  })
