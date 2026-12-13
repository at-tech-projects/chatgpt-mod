import type {
  Loadable,
  Readable,
  RegisteredDestination,
  Support,
  TabOpenOptions,
  TabsView,
} from "@chatgpt-mod/sdk"
import { useReadable, writable } from "@chatgpt-mod/sdk"
import { IconButton, type IconName, iconNames } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { createRoot, type Root } from "react-dom/client"

import type { DomWatcher } from "../page/dom.ts"
import type { TabsProfile } from "../profiles.ts"
import { panelKey } from "../surfaces/panel-registry.ts"

type Open = (plugin: string, tab: string, options?: TabOpenOptions) => Effect.Effect<Support>

const FALLBACK_ICON: IconName = "sparkles"
const iconOf = (name: string | undefined): IconName =>
  iconNames.find((icon) => icon === name) ?? FALLBACK_ICON

const isSelected = (view: Loadable<TabsView>, key: string) =>
  view.status === "ready" && view.value.active === key && view.value.fullView

interface EntriesProps {
  readonly entries: Readable<ReadonlyArray<RegisteredDestination>>
  readonly view: Readable<Loadable<TabsView>>
  readonly profile: TabsProfile
  readonly open: Open
}

/** The plugin entries of the app's main navigation, after the app's own destinations. */
const Entries = ({ entries, view, profile, open }: EntriesProps) => {
  const list = useReadable(entries)
  const current = useReadable(view)
  return list.map((entry) => {
    const key = panelKey(entry.owner.id, entry.tab)
    const selected = isSelected(current, key)
    return (
      <IconButton
        key={key}
        {...profile.navigation.button}
        icon={iconOf(entry.icon)}
        label={entry.label}
        selected={selected}
        aria-current={selected ? "page" : undefined}
        data-chatgpt-mod-destination={key}
        onClick={() => {
          void Effect.runPromise(open(entry.owner.id, entry.tab, { fullView: true }))
        }}
      />
    )
  })
}

/** The list holding the anchor destination and its siblings (the anchor may sit in a wrapper). */
const destinationList = (doc: Document, profile: TabsProfile) => {
  let list = doc.querySelector(profile.navigation.anchor)?.parentElement ?? null
  while (list !== null && list.querySelectorAll(profile.navigation.destination).length < 2) {
    list = list.parentElement
  }
  return list
}

/** Moves the host right after the app's last destination; false when the navigation is absent. */
const place = (doc: Document, profile: TabsProfile, host: HTMLElement) => {
  const last = [...(destinationList(doc, profile)?.children ?? [])].findLast(
    (child) =>
      child.matches(profile.navigation.destination) ||
      child.querySelector(profile.navigation.destination) !== null,
  )
  if (last === undefined) return false
  if (host.previousElementSibling !== last) last.after(host)
  return true
}

/**
 * Navigation entries added by plugins: one host element, placed after the app's destinations
 * and put back after the app re-renders, renders every entry with the kit's IconButton.
 */
export const makeNavigation = (
  doc: Document,
  profile: TabsProfile,
  watcher: DomWatcher,
  view: Readable<Loadable<TabsView>>,
  open: Open,
) =>
  Effect.gen(function* () {
    const entries = writable<ReadonlyArray<RegisteredDestination>>([])
    const host = doc.createElement("div")
    host.dataset["chatgptModNavigation"] = ""
    host.setAttribute("style", "display:contents")
    let root: Root | undefined
    const sync = () => {
      if (entries.get().length === 0) {
        host.remove()
        return
      }
      if (!place(doc, profile, host)) return
      root ??= createRoot(host)
      root.render(<Entries entries={entries} view={view} profile={profile} open={open} />)
    }
    yield* watcher.subscribe(() => {
      if (entries.get().length === 0) return
      if (root === undefined) sync()
      else place(doc, profile, host)
    })
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        root?.unmount()
        host.remove()
      }),
    )
    const add = (destination: RegisteredDestination) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          entries.set([...entries.get(), destination])
          sync()
        }),
        () =>
          Effect.sync(() => {
            entries.set(entries.get().filter((entry) => entry !== destination))
            sync()
          }),
      ).pipe(Effect.as<Support>({ _tag: "Supported" }))
    /** The entries are on screen (for diagnostics and conformance). */
    const placed = () => host.isConnected
    return { add, placed }
  })
