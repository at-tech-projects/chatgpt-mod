import { BRIDGE_GLOBAL, BRIDGE_PREFIX, BridgeChannels } from "@chatgpt-mod/protocol"
import { contextBridge, ipcRenderer } from "electron"

/**
 * Session preload (docs/adr/0010). Runs in the isolated world of every frame, before the app's
 * own preload, and stays dependency-free (no Effect) because it is evaluated for each frame.
 *
 * - exposes the chatgpt-mod bridge to the main world of top-level app:// pages, limited to
 *   `chatgpt-mod:*` channels;
 * - lets the core (main world) transform outgoing payloads of a channel the page sends on, which
 *   is the only way to modify requests: the app's own bridge object is frozen.
 * - lets the core transform the reply of an invoke on such a channel (the entry chosen in a native
 *   menu the page asked for, docs/adr/0020).
 */
type Interceptor = (payload: unknown) => unknown

/** An interceptor that does not answer in time is skipped: the original payload is sent. */
const INTERCEPT_TIMEOUT_MS = 3000

const interceptors = new Map<string, Interceptor>()
const replyInterceptors = new Map<string, Interceptor>()

const withTimeout = (pending: Promise<unknown>, fallback: unknown) => {
  let timer: Parameters<typeof clearTimeout>[0]
  const expired = new Promise<unknown>((resolve) => {
    // A preload cannot depend on Effect; a plain timer is the only scheduler here.
    // oxlint-disable-next-line no-restricted-globals
    timer = setTimeout(() => {
      resolve(fallback)
    }, INTERCEPT_TIMEOUT_MS)
  })
  return Promise.race([pending.catch(() => fallback), expired]).finally(() => {
    clearTimeout(timer)
  })
}

const transform = (registry: Map<string, Interceptor>, channel: string, payload: unknown) => {
  const interceptor = registry.get(channel)
  if (interceptor === undefined) return Promise.resolve(payload)
  try {
    return withTimeout(Promise.resolve(interceptor(payload)), payload)
  } catch {
    return Promise.resolve(payload)
  }
}

type Sender = (payload: unknown) => unknown

/** owl adds ipcRenderer.createAcknowledgedSender(channel); wrap the senders it creates. */
const wrapAcknowledgedSenders = () => {
  const create: unknown = Reflect.get(ipcRenderer, "createAcknowledgedSender")
  if (typeof create !== "function") return
  Reflect.set(ipcRenderer, "createAcknowledgedSender", (channel: string) => {
    const send: unknown = Reflect.apply(create, ipcRenderer, [channel])
    if (typeof send !== "function") return send
    const sender: Sender = async (payload) =>
      Reflect.apply(send, undefined, [await transform(interceptors, channel, payload)])
    return sender
  })
}

const wrapInvoke = () => {
  const invoke = ipcRenderer.invoke.bind(ipcRenderer)
  ipcRenderer.invoke = async (channel: string, ...args: Array<unknown>): Promise<unknown> => {
    const sent = interceptors.has(channel)
      ? [await transform(interceptors, channel, args[0]), ...args.slice(1)]
      : args
    const result: unknown = await invoke(channel, ...sent)
    return replyInterceptors.has(channel) ? transform(replyInterceptors, channel, result) : result
  }
}

const owned = (channel: string) => {
  if (!channel.startsWith(BRIDGE_PREFIX)) throw new Error(`${channel} is not a chatgpt-mod channel`)
  return channel
}

const register = (
  registry: Map<string, Interceptor>,
  channel: string,
  interceptor: Interceptor,
) => {
  registry.set(channel, interceptor)
  return () => {
    if (registry.get(channel) === interceptor) registry.delete(channel)
  }
}

const bridge = {
  version: 1,
  tracker: BridgeChannels.tracker,
  worktree: BridgeChannels.worktree,
  worktreeAccess: BridgeChannels.worktreeAccess,
  invoke: (channel: string, payload: unknown): Promise<unknown> =>
    ipcRenderer.invoke(owned(channel), payload),
  on: (channel: string, listener: (payload: unknown) => void) => {
    const handler = (_event: unknown, payload: unknown) => {
      listener(payload)
    }
    ipcRenderer.on(owned(channel), handler)
    return () => {
      ipcRenderer.removeListener(channel, handler)
    }
  },
  intercept: (channel: string, interceptor: Interceptor) =>
    register(interceptors, channel, interceptor),
  interceptReply: (channel: string, interceptor: Interceptor) =>
    register(replyInterceptors, channel, interceptor),
}

if (location.protocol === "app:" && globalThis.top === globalThis.self) {
  wrapAcknowledgedSenders()
  wrapInvoke()
  contextBridge.exposeInMainWorld(BRIDGE_GLOBAL, bridge)
}
