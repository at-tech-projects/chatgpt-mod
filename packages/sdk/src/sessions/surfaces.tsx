import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect } from "effect"
import type { Scope } from "effect"
import { Component, type ComponentType, type ReactNode, useCallback } from "react"

import type { ConversationSnapshot } from "../chat/conversation.ts"
import type { Support } from "../composer/service.ts"
import { ServicesProvider, useService } from "../react/react-services.tsx"
import { type Readable, useReadable, writable } from "../reactivity/readable.ts"

/** The agent interaction area, including its composer. History stays native. */
export type SessionSurfaceName = "agent"

export interface SessionSurfaceProps {
  readonly chatId: string
}

export interface SessionSurfaceState {
  readonly chatId: string | null
  readonly status: "unavailable" | "native" | "replaced" | "error"
  /** A reservation survives the temporary loss of its target. */
  readonly owner: string | null
}

type Plugin = PluginContext["Service"]
type View = ComponentType<SessionSurfaceProps>

export class SessionSurfaces extends Context.Service<
  SessionSurfaces,
  {
    readonly current: Readable<SessionSurfaceState>
    readonly register: (
      name: SessionSurfaceName,
      plugin: Plugin,
      view: View,
    ) => Effect.Effect<Support, never, Scope.Scope>
    readonly setEnabled: (
      name: SessionSurfaceName,
      plugin: Plugin,
      chatId: string | null,
      enabled: boolean,
    ) => Effect.Effect<Support>
  }
>()("@chatgpt-mod/sdk/SessionSurfaces") {}

/** Register a view for the plugin's lifetime. Each conversation starts in native mode. */
export const replaceSurface = (name: SessionSurfaceName, View: View) =>
  Effect.gen(function* () {
    const surfaces = yield* SessionSurfaces
    const plugin = yield* PluginContext
    const services = yield* Effect.context()
    // The surface boundary must see rendering errors to restore the native controls.
    return yield* surfaces.register(name, plugin, (props) => (
      <ServicesProvider services={services}>
        <View {...props} />
      </ServicesProvider>
    ))
  })

/** Actions capture this render's chat id, so a delayed click cannot switch another chat. */
export const useSessionSurface = (name: SessionSurfaceName) => {
  const surfaces = useService(SessionSurfaces)
  const plugin = useService(PluginContext)
  const { chatId, status, owner } = useReadable(surfaces.current)
  const enable = useCallback(
    () => Effect.runPromise(surfaces.setEnabled(name, plugin, chatId, true)),
    [surfaces, name, plugin, chatId],
  )
  const disable = useCallback(
    () => Effect.runPromise(surfaces.setEnabled(name, plugin, chatId, false)),
    [surfaces, name, plugin, chatId],
  )
  const enabled = owner === plugin.id
  return {
    chatId,
    enabled,
    status: owner !== null && !enabled ? ("conflict" as const) : status,
    enable,
    disable,
  }
}

interface Mount {
  readonly intact: () => boolean
  readonly dispose: () => void
}

interface SurfaceHost<T> {
  readonly resolve: (chatId: string) => T | null
  readonly mount: (target: T, view: ReactNode) => Mount
  readonly onFailure?: Effect.Effect<void>
}

interface Claim {
  readonly plugin: Plugin
  readonly View: View
  failed: boolean
}

class SurfaceBoundary extends Component<
  { readonly children: ReactNode; readonly onFailure: () => void },
  { readonly failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch() {
    // React cannot unmount its root while committing the error boundary.
    queueMicrotask(this.props.onFailure)
  }

  override render() {
    return this.state.failed ? null : this.props.children
  }
}

const supported: Support = { _tag: "Supported" }
const unsupported = (reason: string): Support => ({ _tag: "Unsupported", reason })

/** One registry per window, shared by the adapter and the test core. */
class Registry<T extends object> {
  private readonly views = new Map<Plugin, View>()
  private readonly claims = new Map<string, Claim>()
  readonly current = writable<SessionSurfaceState>({
    chatId: null,
    owner: null,
    status: "unavailable",
  })
  readonly conversation: Readable<ConversationSnapshot>
  readonly host: SurfaceHost<T> | null
  private mounted: { target: T; claim: Claim; root: Mount } | undefined
  private unsubscribe: (() => void) | undefined

  constructor(conversation: Readable<ConversationSnapshot>, host: SurfaceHost<T> | null) {
    this.conversation = conversation
    this.host = host
  }

  register(plugin: Plugin, view: View) {
    return Effect.acquireRelease(
      Effect.sync(() => {
        if (this.views.has(plugin)) return unsupported("Surface already registered")
        this.views.set(plugin, view)
        this.unsubscribe ??= this.conversation.subscribe(this.refresh)
        this.refresh()
        return supported
      }),
      (result) =>
        Effect.sync(() => {
          if (result._tag === "Supported") this.remove(plugin)
        }),
    ).pipe(
      Effect.map((result) =>
        this.host === null ? unsupported("Unsupported session surface") : result,
      ),
    )
  }

  private remove(plugin: Plugin) {
    this.views.delete(plugin)
    for (const [chatId, claim] of this.claims) {
      if (claim.plugin === plugin) this.claims.delete(chatId)
    }
    this.refresh()
    if (this.views.size === 0) {
      this.unsubscribe?.()
      this.unsubscribe = undefined
    }
  }

  change(plugin: Plugin, chatId: string | null, enabled: boolean): Support {
    const View = this.views.get(plugin)
    if (View === undefined) return unsupported("Surface not registered")
    if (chatId === null || chatId !== this.conversation.get().chatId) {
      return unsupported("No matching active conversation")
    }
    const claim = this.claims.get(chatId)
    if (claim !== undefined && claim.plugin !== plugin && !claim.failed) {
      return unsupported("Surface owned by another plugin")
    }
    if (enabled) {
      this.refresh()
      const { status } = this.current.get()
      if (status === "unavailable") return unsupported("Surface unavailable")
      if (status === "replaced") return supported
      this.claims.set(chatId, { plugin, View, failed: false })
    } else if (claim?.plugin === plugin) this.claims.delete(chatId)
    this.refresh()
    return supported
  }

  private render(chatId: string, target: T, claim: Claim, host: SurfaceHost<T>) {
    const { View } = claim
    const fail = () => {
      if (this.mounted?.root !== root) return
      claim.failed = true
      this.refresh()
      const log = Effect.logError(`[chatgpt-mod] ${claim.plugin.id} session surface failed`)
      Effect.runFork(Effect.andThen(log, host.onFailure ?? Effect.void))
    }
    const root = host.mount(
      target,
      <SurfaceBoundary onFailure={fail}>
        <View chatId={chatId} />
      </SurfaceBoundary>,
    )
    this.mounted = { target, claim, root }
  }

  private sync(chatId: string | null, claim: Claim | undefined): SessionSurfaceState["status"] {
    const target = this.target(chatId)
    const previous = this.mounted
    if (previous !== undefined) {
      if (
        previous.target === target &&
        previous.claim === claim &&
        !claim.failed &&
        previous.root.intact()
      )
        return "replaced"
      this.mounted = undefined
      previous.root.dispose()
    }
    if (target === null || chatId === null || this.host === null) return "unavailable"
    if (claim === undefined) return "native"
    if (claim.failed) return "error"
    this.render(chatId, target, claim, this.host)
    return "replaced"
  }

  private target(chatId: string | null) {
    if (this.views.size === 0 || chatId === null || chatId.trim() === "") return null
    return this.host?.resolve(chatId) ?? null
  }

  readonly refresh = () => {
    const { chatId } = this.conversation.get()
    const claim = chatId === null ? undefined : this.claims.get(chatId)
    const status = this.sync(chatId, claim)
    const owner = claim === undefined || claim.failed ? null : claim.plugin.id
    const before = this.current.get()
    if (before.chatId !== chatId || before.owner !== owner || before.status !== status) {
      this.current.set({ chatId, owner, status })
    }
  }
}

export const makeSessionSurfaceService = <T extends object>(
  name: SessionSurfaceName,
  conversation: Readable<ConversationSnapshot>,
  host: SurfaceHost<T> | null,
) => {
  const registry = new Registry(conversation, host)
  const service: SessionSurfaces["Service"] = {
    current: registry.current,
    register: (key: string, plugin, view) =>
      key === name
        ? registry.register(plugin, view)
        : Effect.succeed(unsupported("Unknown session surface")),
    setEnabled: (key: string, plugin, chatId, enabled) =>
      Effect.sync(() =>
        key === name
          ? registry.change(plugin, chatId, enabled)
          : unsupported("Unknown session surface"),
      ),
  }
  return { service, refresh: registry.refresh }
}
