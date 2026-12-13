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
 * Plugins that mounted Anchors.Settings.Section, and which page is open (docs/adr/0031). The page
 * lists them; the slots render only the components of the open page (the core's on the list), so
 * fifty installed mods still mount a single settings component at a time.
 */
export interface ModsDirectory {
  /** The core's own plugin: its section stays on the list instead of getting a page. */
  readonly coreId: string
  /** Lists the plugin until the returned function runs (a plugin may mount several sections). */
  readonly register: (owner: Owner) => () => void
  readonly snapshot: () => ModsSnapshot
  readonly open: (id: string | null) => void
  /**
   * Whether components of this plugin render now, provided the Mods page is on screen: the open
   * plugin, and the core (hidden by the page while another plugin is open, so that coming back
   * to the list restores it at once).
   */
  readonly isLive: (id: string) => boolean
  readonly subscribe: (listener: () => void) => () => void
}

type Owners = Map<string, { readonly owner: Owner; count: number }>

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true })

const snapshotOf = (owners: Owners, coreId: string, current: string | null): ModsSnapshot => ({
  mods: [...owners.values()]
    .map((entry) => entry.owner)
    .filter((owner) => owner.id !== coreId)
    .toSorted((a, b) => collator.compare(a.name, b.name) || collator.compare(a.id, b.id)),
  core: owners.has(coreId),
  current: current !== null && owners.has(current) ? current : null,
})

/** Counts the mounts of each plugin; false when its last mount is gone. */
const count = (owners: Owners, owner: Owner, step: 1 | -1) => {
  const entry = owners.get(owner.id)
  if (entry === undefined) {
    if (step === 1) owners.set(owner.id, { owner, count: 1 })
    return step === 1
  }
  entry.count += step
  if (entry.count > 0) return true
  owners.delete(owner.id)
  return false
}

export const makeModsDirectory = (coreId: string): ModsDirectory => {
  const owners: Owners = new Map()
  const listeners = new Set<() => void>()
  let current: string | null = null
  let snapshot = snapshotOf(owners, coreId, current)
  const changed = () => {
    snapshot = snapshotOf(owners, coreId, current)
    for (const listener of listeners) listener()
  }
  return {
    coreId,
    register: (owner) => {
      count(owners, owner, 1)
      changed()
      let registered = true
      return () => {
        if (!registered) return
        registered = false
        if (!count(owners, owner, -1) && current === owner.id) current = null
        changed()
      }
    },
    snapshot: () => snapshot,
    open: (id) => {
      if (current === id) return
      current = id
      changed()
    },
    isLive: (id) => id === coreId || id === snapshot.current,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
