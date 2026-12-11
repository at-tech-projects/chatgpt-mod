import { HOST_GLOBAL, HostBoot, PROTOCOL_VERSION, type SharedModule } from "@chatgpt-mod/protocol"
import { makeHost, type Plugin, type PluginStatus } from "@chatgpt-mod/runtime"
import { Effect, Exit, Schema, Scope } from "effect"

/** Shape of globalThis.__chatgptMod in app pages (also handy from the DevTools console). */
export interface HostApi {
  readonly protocol: number
  readonly modules: Readonly<Record<SharedModule, unknown>>
  readonly configure: (boot: unknown) => void
  readonly register: (plugin: Plugin) => Promise<PluginStatus>
  readonly unregister: (id: string) => Promise<boolean>
  readonly status: () => ReadonlyArray<PluginStatus>
  /** Which anchors the core resolves on this page (live contract check of the Codex adapter). */
  readonly diagnostics: () => unknown
  /** Runs an on-demand check of the core ("conformance", "fidelity"; docs/specs/fidelity.md). */
  readonly probe: (name: string) => Promise<unknown>
  readonly dispose: () => void
}

/** Core plugins (the Codex adapter) started before user plugins, once the app version is known. */
export interface HostCore {
  readonly plugins: (
    boot: HostBoot,
  ) => ReadonlyArray<{ readonly plugin: Plugin; readonly config: unknown }>
  readonly diagnose: (appVersion: string) => unknown
  readonly probe: (name: string) => Promise<unknown>
}

const isHostApi = (value: unknown): value is HostApi =>
  typeof value === "object" &&
  value !== null &&
  "dispose" in value &&
  typeof value.dispose === "function"

const report = (status: PluginStatus) =>
  status.state === "failed"
    ? Effect.logWarning(`[chatgpt-mod] ${status.id} failed: ${status.error ?? ""}`)
    : Effect.logInfo(`[chatgpt-mod] ${status.id} ${status.state}`, status.missing)

export const createHostApi = (
  modules: Readonly<Record<SharedModule, unknown>>,
  core: HostCore,
): HostApi => {
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  let boot: HostBoot = { protocol: PROTOCOL_VERSION, appVersion: "", configs: {}, settings: {} }
  const load = (plugin: Plugin, config: unknown) =>
    host.load(plugin, config).pipe(Effect.tap(report))

  return {
    protocol: PROTOCOL_VERSION,
    modules,
    configure: (raw) => {
      const decoded = Schema.decodeUnknownExit(HostBoot)(raw)
      if (Exit.isFailure(decoded)) {
        Effect.runFork(Effect.logError("[chatgpt-mod] invalid boot payload", decoded.cause))
        return
      }
      boot = decoded.value
      const plugins = core.plugins(boot)
      Effect.runFork(Effect.forEach(plugins, ({ plugin, config }) => load(plugin, config)))
    },
    register: (plugin) => Effect.runPromise(load(plugin, boot.configs[plugin.id] ?? {})),
    unregister: (id) => Effect.runPromise(host.unload(id)),
    status: () => Effect.runSync(host.status),
    diagnostics: () => core.diagnose(boot.appVersion),
    probe: (name) => core.probe(name),
    dispose: () => {
      Effect.runFork(Scope.close(scope, Exit.void))
    },
  }
}

/** Installs the host on globalThis, disposing a previous host (re-injection during development). */
export const installHost = (modules: Readonly<Record<SharedModule, unknown>>, core: HostCore) => {
  const previous: unknown = Reflect.get(globalThis, HOST_GLOBAL)
  if (isHostApi(previous)) previous.dispose()
  const api = createHostApi(modules, core)
  Reflect.set(globalThis, HOST_GLOBAL, api)
  return api
}
