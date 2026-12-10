import type { Settings } from "@chatgpt-mod/sdk"

const PREFIX = "chatgpt-mod:"

/** Plugin settings in the renderer's localStorage (shared by every window of the profile). */
export const makeLocalSettings = (view: Window): Settings["Service"] => {
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  view.addEventListener("storage", notify)
  return {
    read: (plugin, key) => view.localStorage.getItem(`${PREFIX}${plugin}:${key}`) ?? undefined,
    write: (plugin, key, json) => {
      view.localStorage.setItem(`${PREFIX}${plugin}:${key}`, json)
      notify()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
