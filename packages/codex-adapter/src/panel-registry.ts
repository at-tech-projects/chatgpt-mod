import { type Readable, type RegisteredPanel, writable } from "@chatgpt-mod/sdk"

/** Panels registered by plugins ("<plugin>/<panel>"), shared by panels, windows and tabs. */
export interface PanelRegistry {
  readonly all: Readable<ReadonlyMap<string, RegisteredPanel>>
  readonly get: (key: string) => RegisteredPanel | undefined
  readonly add: (key: string, panel: RegisteredPanel) => void
  readonly remove: (key: string) => void
}

export const panelKey = (plugin: string, panel: string) => `${plugin}/${panel}`

export const makePanelRegistry = (): PanelRegistry => {
  const all = writable<ReadonlyMap<string, RegisteredPanel>>(new Map())
  return {
    all,
    get: (key) => all.get().get(key),
    add: (key, panel) => {
      all.set(new Map([...all.get(), [key, panel]]))
    },
    remove: (key) => {
      const next = new Map(all.get())
      next.delete(key)
      all.set(next)
    },
  }
}
