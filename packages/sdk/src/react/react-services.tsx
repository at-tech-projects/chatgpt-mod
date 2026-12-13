import { Context, Effect } from "effect"
import { Component, createContext, type ReactNode, useContext } from "react"

const ServicesContext = createContext<Context.Context<never> | null>(null)

/** Gives components mounted by a plugin access to that plugin's services. */
export const ServicesProvider = ({
  services,
  children,
}: {
  readonly services: Context.Context<never>
  readonly children: ReactNode
}) => <ServicesContext value={services}>{children}</ServicesContext>

/**
 * Reads a service from the plugin that mounted the component. The plugin must list the service
 * in `inject` (or receive it from the host, like PluginContext); otherwise this throws.
 */
export const useService = <I, S>(key: Context.Key<I, S>): S => {
  const services = useContext(ServicesContext)
  const service = services === null ? undefined : Context.getOrUndefined(services, key)
  if (service === undefined) {
    throw new Error(`Service ${key.key} is not available here: add it to the plugin's inject list.`)
  }
  return service
}

interface BoundaryProps {
  readonly plugin: string
  readonly children: ReactNode
}

/** Contains a crash in a plugin component: it renders nothing and the error is logged. */
export class PluginBoundary extends Component<BoundaryProps, { readonly failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    Effect.runFork(
      Effect.logError(`[chatgpt-mod] ${this.props.plugin} crashed while rendering`, error),
    )
  }

  override render() {
    return this.state.failed ? null : this.props.children
  }
}
