import {
  type AdapterEnvironment,
  type CoreBridge,
  makeCodexAdapter,
} from "@chatgpt-mod/codex-adapter"
import { makeHost, type Plugin } from "@chatgpt-mod/runtime"
import { act } from "@testing-library/react"
import { Effect, Exit, Scope } from "effect"

const VERIFIED = "26.1201.41126"

export const fixture = (name: string) =>
  Bun.file(new URL(`fixtures/${name}`, import.meta.url)).text()

/** Loads the adapter (with `env`) then `plugins` on the current document. */
export const startCore = async (
  plugins: ReadonlyArray<Plugin>,
  env: Partial<AdapterEnvironment> & {
    readonly appVersion?: string
    readonly settings?: Readonly<Record<string, Readonly<Record<string, string>>>>
    /** Core options (config.json plugins["codex-adapter"].config). */
    readonly core?: unknown
  } = {},
) => {
  const adapter = makeCodexAdapter({
    bridge: env.bridge,
    windowPanel: env.windowPanel ?? null,
    ...(env.report === undefined ? {} : { report: env.report }),
  })
  const scope = Scope.makeUnsafe()
  const host = Effect.runSync(Scope.provide(makeHost, scope))
  const statuses = await act(() =>
    Effect.runPromise(
      Effect.forEach([adapter, ...plugins], (plugin) =>
        host.load(
          plugin,
          plugin === adapter
            ? {
                appVersion: env.appVersion ?? VERIFIED,
                settings: env.settings ?? {},
                core: env.core,
              }
            : {},
        ),
      ),
    ),
  )
  const close = () => act(() => Effect.runPromise(Scope.close(scope, Exit.void)))
  return { statuses, host, close }
}

/** In-memory preload bridge: records invocations, answers from answers (channel → reply), lets
 * the test emit events and run the interceptors of the core. */
export const fakeBridge = (
  answers: Readonly<Record<string, (payload: unknown) => unknown>> = {},
) => {
  const invoked: Array<{ readonly channel: string; readonly payload: unknown }> = []
  const listeners = new Map<string, Set<(payload: unknown) => void>>()
  const interceptors = new Map<string, (payload: unknown) => unknown>()
  const replyInterceptors = new Map<string, (reply: unknown) => unknown>()
  const bridge: CoreBridge = {
    invoke: (channel, payload) => {
      invoked.push({ channel, payload })
      return Promise.resolve(answers[channel]?.(payload) ?? null)
    },
    on: (channel, listener) => {
      const set = listeners.get(channel) ?? new Set()
      listeners.set(channel, set)
      set.add(listener)
      return () => {
        set.delete(listener)
      }
    },
    intercept: (channel, interceptor) => {
      interceptors.set(channel, interceptor)
      return () => {
        interceptors.delete(channel)
      }
    },
    interceptReply: (channel, interceptor) => {
      replyInterceptors.set(channel, interceptor)
      return () => {
        replyInterceptors.delete(channel)
      }
    },
    channels: {
      settingsWrite: "w",
      settingsChanged: "c",
      windowOpen: "o",
      contextMenuPrepare: "menu-prepare",
      contextMenuSelect: "menu-select",
      windowControl: "window-control",
      windowState: "window-state",
      windowStateChanged: "window-changed",
      shortcutsSet: "shortcuts-set",
      shortcutPressed: "shortcut-pressed",
      nativeInfo: "native-info",
    },
  }
  const emit = (channel: string, payload: unknown) => {
    for (const listener of listeners.get(channel) ?? []) listener(payload)
  }
  return { bridge, invoked, emit, interceptors, replyInterceptors }
}

/** What the main process sends to the page: a window message from the page itself. */
export const receive = async (data: unknown) => {
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", { data, source: window }))
    await Promise.resolve()
  })
}
