import type { CoreBridge } from "@chatgpt-mod/codex-adapter"
import { BRIDGE_GLOBAL, BridgeChannels, PANEL_QUERY } from "@chatgpt-mod/protocol"

const { tracker, worktree, worktreeAccess, ...legacyChannels } = BridgeChannels

const method = (target: object, name: string) => {
  const value: unknown = Reflect.get(target, name)
  return typeof value === "function" ? value : undefined
}

/**
 * The preload bridge exposed on `global` (docs/adr/0010), adapted for the core; undefined when
 * the preload did not run (older loader, other session): the core then degrades.
 */
export const readBridge = (global: object): CoreBridge | undefined => {
  const raw: unknown = Reflect.get(global, BRIDGE_GLOBAL)
  if (typeof raw !== "object" || raw === null) return undefined
  const invoke = method(raw, "invoke")
  const on = method(raw, "on")
  const intercept = method(raw, "intercept")
  const interceptReply = method(raw, "interceptReply")
  if (invoke === undefined || on === undefined || intercept === undefined) return undefined
  const wrap =
    (fn: NonNullable<ReturnType<typeof method>>) =>
    (channel: string, interceptor: (payload: unknown) => unknown) => {
      const off: unknown = Reflect.apply(fn, raw, [channel, interceptor])
      return () => {
        if (typeof off === "function") Reflect.apply(off, undefined, [])
      }
    }
  return {
    invoke: (channel, payload) => Promise.resolve(Reflect.apply(invoke, raw, [channel, payload])),
    on: (channel, listener) => {
      const off: unknown = Reflect.apply(on, raw, [channel, listener])
      return () => {
        if (typeof off === "function") Reflect.apply(off, undefined, [])
      }
    },
    intercept: wrap(intercept),
    ...(interceptReply === undefined ? {} : { interceptReply: wrap(interceptReply) }),
    channels: {
      ...legacyChannels,
      ...(Reflect.get(raw, "tracker") === tracker ? { tracker } : {}),
      ...(Reflect.get(raw, "worktree") === worktree ? { worktree } : {}),
      ...(Reflect.get(raw, "worktree") === worktree &&
      Reflect.get(raw, "worktreeAccess") === worktreeAccess
        ? { worktreeAccess }
        : {}),
    },
  }
}

/** Panel a chatgpt-mod window was opened for ("<plugin>/<panel>"), from the page URL. */
export const windowPanelOf = (search: string) => new URLSearchParams(search).get(PANEL_QUERY)
