import type { Owner } from "@chatgpt-mod/sdk"

/** What the Mods page shows: the listed plugins, the core's section and the open page. */
export interface ModsSnapshot {
  /** Plugins with a settings page, sorted by name (the core is not listed). */
  readonly mods: ReadonlyArray<Owner>
  /** Whether the core mounted its own section, shown on the list. */
  readonly core: boolean
  /** Plugin whose page is open, null on the list. */
  readonly current: string | null
}

/**
 * Plugins that mounted Anchors.Settings.Section, and which page is open (docs/adr/0029). The page
 * lists them; the slots render only the components of the open page (the core's on the list), so
 * fifty installed mods still mount a single settings component at a time.
 */
export interface ModsDirectory {
  /** Lists the plugin until the returned function runs (a plugin may mount several sections). */
  readonly register: (owner: Owner) => () => void
  readonly snapshot: () => ModsSnapshot
  readonly open: (id: string | null) => void
  /** Whether components of this plugin render now, provided the Mods page is on screen. */
  readonly isLive: (id: string) => boolean
  readonly subscribe: (listener: () => void) => () => void
}

export const makeModsDirectory = (coreId: string): ModsDirectory => {
  const owners = new Map<string, { readonly owner: Owner; count: number }>()
  const listeners = new Set<() => void>()
  const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true })
  let current: string | null = null
  const build = (): ModsSnapshot => ({
    mods: [...owners.values()]
      .map((entry) => entry.owner)
      .filter((owner) => owner.id !== coreId)
      .toSorted((a, b) => collator.compare(a.name, b.name) || collator.compare(a.id, b.id)),
    core: owners.has(coreId),
    current: current !== null && owners.has(current) ? current : null,
  })
  let snapshot = build()
  const changed = () => {
    snapshot = build()
    for (const listener of [...listeners]) listener()
  }
  const release = (id: string) => {
    const entry = owners.get(id)
    if (entry === undefined) return
    entry.count -= 1
    if (entry.count > 0) return
    owners.delete(id)
    if (current === id) current = null
  }
  return {
    register: (owner) => {
      const entry = owners.get(owner.id)
      if (entry === undefined) owners.set(owner.id, { owner, count: 1 })
      else entry.count += 1
      changed()
      let registered = true
      return () => {
        if (!registered) return
        registered = false
        release(owner.id)
        changed()
      }
    },
    snapshot: () => snapshot,
    open: (id) => {
      if (current === id) return
      current = id
      changed()
    },
    isLive: (id) => (snapshot.current === null ? id === coreId : id === snapshot.current),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
