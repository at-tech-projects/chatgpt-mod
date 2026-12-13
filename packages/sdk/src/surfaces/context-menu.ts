import { PluginContext } from "@chatgpt-mod/runtime"
import { Cause, Context, Effect } from "effect"
import type { Scope } from "effect"
import { useEffect, useRef } from "react"

import type { Support } from "../composer/service.ts"
import { useService } from "../react/react-services.tsx"
import { useScoped } from "../react/scoped.ts"
import type { Owner } from "./slots.tsx"

/** What was under the pointer when a context menu opened. */
export type MenuTarget =
  | {
      readonly kind: "message"
      readonly messageId: string
      readonly chatId: string | null
      readonly turnId: string | null
      readonly role: "user" | "assistant"
      /** Plain text of the message as shown. */
      readonly text: string
    }
  | { readonly kind: "chat"; readonly chatId: string; readonly title: string | null }
  | { readonly kind: "project"; readonly projectId: string; readonly name: string | null }
  | { readonly kind: "selection"; readonly text: string; readonly editable: boolean }
  | { readonly kind: "link"; readonly url: string; readonly text: string }
  | { readonly kind: "composer"; readonly draft: string; readonly selection: string }

export type MenuTargetKind = MenuTarget["kind"]
export type MenuTargetOf<K extends MenuTargetKind> = Extract<MenuTarget, { readonly kind: K }>

export interface MenuContext<K extends MenuTargetKind> {
  /** The target the entry was added for (the first one of its kinds). */
  readonly target: MenuTargetOf<K>
  /** Every target of the menu: a link inside a message gives a link and a message. */
  readonly targets: ReadonlyArray<MenuTarget>
}

type Select<K extends MenuTargetKind> = (context: MenuContext<K>) => void | Effect.Effect<unknown>
type Dynamic<K extends MenuTargetKind, A> = A | ((context: MenuContext<K>) => A)

export interface ContextSubmenuItem<K extends MenuTargetKind> {
  readonly label: Dynamic<K, string>
  /** A kit icon name (iconNames of @chatgpt-mod/ui). */
  readonly icon?: string
  readonly enabled?: Dynamic<K, boolean>
  readonly onSelect: Select<K>
}

/** An entry added to the context menus of the app, in a "Mods" section after the app's own. */
export interface ContextMenuItem<K extends MenuTargetKind> {
  /** Kinds of targets whose menu shows the entry. */
  readonly target: K | ReadonlyArray<K>
  readonly label: Dynamic<K, string>
  /** A kit icon name (iconNames of @chatgpt-mod/ui); drawn natively where the menu is native. */
  readonly icon?: string
  /** Shows the entry only when this returns true. */
  readonly when?: (context: MenuContext<K>) => boolean
  readonly enabled?: Dynamic<K, boolean>
  /** Sort key among the "Mods" entries (default 0), then registration order. */
  readonly order?: number
  readonly onSelect?: Select<K>
  /** Sub-entries ("separator" draws a line); one level. */
  readonly submenu?: ReadonlyArray<ContextSubmenuItem<K> | "separator">
}

/** An entry evaluated for one menu: what the core draws, and what a click runs. */
export interface ResolvedMenuEntry {
  readonly label: string
  readonly icon: string | null
  readonly enabled: boolean
  readonly select: (() => void) | null
  readonly submenu: ReadonlyArray<ResolvedMenuEntry | "separator"> | null
}

/** A plugin's entry as the core sees it: its kinds and how to evaluate it for given targets. */
export interface MenuContribution {
  readonly owner: Owner
  readonly kinds: ReadonlyArray<MenuTargetKind>
  readonly resolve: (
    targets: ReadonlyArray<MenuTarget>,
  ) => { readonly order: number; readonly entry: ResolvedMenuEntry } | null
}

/** Context menus of the window; implemented by the core for each Codex build (docs/adr/0020). */
export class ContextMenu extends Context.Service<
  ContextMenu,
  {
    /** Shows the entry in matching menus until the scope closes; Unsupported when none can. */
    readonly add: (contribution: MenuContribution) => Effect.Effect<Support, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/ContextMenu") {}

const run = (owner: Owner, result: void | Effect.Effect<unknown>) => {
  if (!Effect.isEffect(result)) return
  Effect.runFork(
    result.pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning(`[chatgpt-mod] menu entry of ${owner.id} failed`, Cause.pretty(cause)),
      ),
    ),
  )
}

const text = <K extends MenuTargetKind>(label: Dynamic<K, string>, context: MenuContext<K>) =>
  typeof label === "string" ? label : label(context)

const flag = <K extends MenuTargetKind>(enabled: Dynamic<K, boolean>, context: MenuContext<K>) =>
  typeof enabled === "boolean" ? enabled : enabled(context)

const leaf = <K extends MenuTargetKind>(
  owner: Owner,
  item: Omit<ContextSubmenuItem<K>, "onSelect">,
  context: MenuContext<K>,
  onSelect: Select<K> | undefined,
): ResolvedMenuEntry => ({
  label: text(item.label, context),
  icon: item.icon ?? null,
  enabled: flag(item.enabled ?? true, context),
  select:
    onSelect === undefined
      ? null
      : () => {
          run(owner, onSelect(context))
        },
  submenu: null,
})

const evaluate = <K extends MenuTargetKind>(
  owner: Owner,
  item: ContextMenuItem<K>,
  context: MenuContext<K>,
): ResolvedMenuEntry | null => {
  if (item.when !== undefined && !item.when(context)) return null
  return {
    ...leaf(owner, item, context, item.onSelect),
    submenu:
      item.submenu?.map((sub) =>
        sub === "separator" ? sub : leaf(owner, sub, context, sub.onSelect),
      ) ?? null,
  }
}

const kindsOf = <K extends MenuTargetKind>(item: ContextMenuItem<K>): ReadonlyArray<K> =>
  typeof item.target === "string" ? [item.target] : item.target

/** The core-facing form of an entry; the item is read again each time a menu opens. */
const contribution = <K extends MenuTargetKind>(
  owner: Owner,
  kinds: ReadonlyArray<K>,
  current: () => ContextMenuItem<K> | null,
): MenuContribution => ({
  owner,
  kinds,
  resolve: (targets) => {
    const item = current()
    const target = targets.find((candidate): candidate is MenuTargetOf<K> =>
      kinds.some((kind) => kind === candidate.kind),
    )
    if (item === null || target === undefined) return null
    try {
      const entry = evaluate(owner, item, { target, targets })
      return entry === null ? null : { order: item.order ?? 0, entry }
    } catch (error) {
      Effect.runFork(Effect.logWarning(`[chatgpt-mod] menu entry of ${owner.id} failed`, error))
      return null
    }
  },
})

/** Adds an entry to the app's context menus until the plugin stops (inject ContextMenu). */
const add = <K extends MenuTargetKind>(item: ContextMenuItem<K>) =>
  Effect.gen(function* () {
    const menu = yield* ContextMenu
    const plugin = yield* PluginContext
    const owner = { id: plugin.id, name: plugin.name }
    return yield* menu.add(contribution(owner, kindsOf(item), () => item))
  })

export const contextMenu = { add }

/** Adds an entry while the component is mounted; null removes it. Reads the latest item. */
export const useContextMenuItem = <K extends MenuTargetKind>(item: ContextMenuItem<K> | null) => {
  const menu = useService(ContextMenu)
  const plugin = useService(PluginContext)
  const latest = useRef(item)
  useEffect(() => {
    latest.current = item
  })
  const kinds = item === null ? null : kindsOf(item)
  const key = kinds?.join(",") ?? ""
  useScoped(
    () =>
      kinds === null
        ? null
        : menu.add(contribution({ id: plugin.id, name: plugin.name }, kinds, () => latest.current)),
    [menu, plugin, key],
  )
}

/**
 * The "Mods" entries of a menu for the given targets, in display order (core and test kit).
 * An entry shows once even when several of its kinds are present.
 */
export const resolveContextMenu = (
  contributions: ReadonlyArray<MenuContribution>,
  targets: ReadonlyArray<MenuTarget>,
): ReadonlyArray<ResolvedMenuEntry> =>
  contributions
    .flatMap((item, index) => {
      const resolved = item.resolve(targets)
      return resolved === null ? [] : [{ ...resolved, index }]
    })
    .toSorted((a, b) => a.order - b.order || a.index - b.index)
    .map((resolved) => resolved.entry)
