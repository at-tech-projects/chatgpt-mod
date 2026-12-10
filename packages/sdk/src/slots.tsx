import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect } from "effect"
import type { Scope } from "effect"
import { type ComponentType, createElement } from "react"

import type { Anchor } from "./anchors.ts"
import { PluginBoundary, ServicesProvider } from "./react-services.tsx"

export type MountResult =
  | { readonly _tag: "Mounted" }
  | { readonly _tag: "Unsupported"; readonly reason: string }

/** Props handed by the core to a mounted component, as declared by its anchor. */
export type AnchorProps = Readonly<Record<string, unknown>>

/** Renders React components on anchors; implemented by the core for each Codex build. */
export class Slots extends Context.Service<
  Slots,
  {
    readonly mount: (
      anchorId: string,
      component: ComponentType<AnchorProps>,
    ) => Effect.Effect<MountResult, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/Slots") {}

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
    const plugin = yield* PluginContext
    const services = yield* Effect.context()
    const WithServices = (props: AnchorProps) => {
      // The core passes the props declared by `anchor` in Anchors (single source of truth).
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const anchorProps = props as Props
      return (
        <PluginBoundary plugin={plugin.id}>
          <ServicesProvider services={services}>
            {createElement(component, anchorProps)}
          </ServicesProvider>
        </PluginBoundary>
      )
    }
    return yield* slots.mount(anchor.id, WithServices)
  })
