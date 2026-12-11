import { Effect } from "effect"

import { providersAbove, routerAbove } from "../codex-react/fiber.ts"
import type { ModuleCache } from "../codex-react/modules.ts"
import { isObject, keysOf, method, prop } from "../codex-react/reflect.ts"
import type { BuildProfile, TabsProfile } from "../profiles.ts"

/** The app's tab panel controller: its methods take the chat scope first. */
export interface Controller {
  readonly raw: object
  readonly call: (name: string, ...args: ReadonlyArray<unknown>) => unknown
  /** Store atoms of the strip, read through a scope. */
  readonly tabs: unknown
  readonly active: unknown
}

/** The app's registry of tab types, by kind (persisted tabs are restored through it). */
export interface Registry {
  readonly get: (kind: string) => unknown
  readonly register: (type: object) => void
}

/** The store of the chat on screen, holding its tabs. */
export interface ChatScope {
  readonly raw: object
  /** Stable identity of the chat across restarts (where its plugin tabs are remembered). */
  readonly id: string
  readonly get: (atom: unknown) => unknown
  /** Calls `listener` whenever an atom it read through `get` changes; returns the unsubscribe. */
  readonly watch: (listener: (get: (atom: unknown) => unknown) => void) => () => void
}

const METHODS = ["openTab", "closeTab", "activateTab"]

const isController = (value: unknown, panel: string): value is object =>
  isObject(value) &&
  METHODS.every((name) => typeof prop(value, name) === "function") &&
  prop(value, "tabs$") !== undefined &&
  prop(value, "activeTab$") !== undefined &&
  prop(value, "panelId") === panel

const exportsOf = (modules: ModuleCache, id: string) => {
  const exported = modules.exports(id)
  return keysOf(exported).map((key) => prop(exported, key))
}

const controllerOf = (raw: object): Controller => ({
  raw,
  call: (name, ...args) => method(raw, name)?.(...args),
  tabs: prop(raw, "tabs$"),
  active: prop(raw, "activeTab$"),
})

/** The controller of the profile's panel: in the hinted module, else anywhere in the cache. */
export const findController = (modules: ModuleCache, profile: TabsProfile) => {
  const inModule = (id: string) =>
    exportsOf(modules, id).find((value) => isController(value, profile.controller.panel))
  const found =
    inModule(profile.controller.module) ??
    modules
      .ids()
      .map(inModule)
      .find((value) => value !== undefined)
  return found === undefined || !isController(found, profile.controller.panel)
    ? undefined
    : controllerOf(found)
}

/**
 * Only functions whose source is a plain map lookup (`function(e){return o.get(e)}`) are ever
 * called while searching: calling an unknown export could change the app's state.
 */
const LOOKUP =
  /^function\s*[\w$]*\s*\(\s*[\w$]+\s*\)\s*\{\s*return [\w$]+\.get\([\w$]+\)\s*;?\s*\}$/u
const isLookup = (value: unknown): value is (kind: string) => unknown =>
  typeof value === "function" && value.length === 1 && LOOKUP.test(String(value))
/** Registers a type by its kind (`o.set(e.kind,e)`), keeping an existing one. */
const isRegister = (value: unknown): value is (type: object) => unknown =>
  typeof value === "function" &&
  value.length === 1 &&
  String(value).includes(".set(") &&
  String(value).includes(".kind")

const registryIn = (values: ReadonlyArray<unknown>, probeKind: string): Registry | undefined => {
  const get = values.find(
    (value) => isLookup(value) && prop(value(probeKind), "kind") === probeKind,
  )
  const register = values.find(isRegister)
  if (!isLookup(get) || !isRegister(register)) return undefined
  return {
    get: (kind) => get(kind),
    register: (type) => {
      register(type)
    },
  }
}

export const findRegistry = (modules: ModuleCache, profile: TabsProfile) => {
  const probe = profile.registry.probeKind
  const hinted = registryIn(exportsOf(modules, profile.registry.module), probe)
  if (hinted !== undefined) return hinted
  for (const id of modules.ids()) {
    const values = exportsOf(modules, id)
    const found = values.some(isLookup) ? registryIn(values, probe) : undefined
    if (found !== undefined) return found
  }
  return hinted
}

/** First string among the profile's identity keys (the chat id, else the page). */
const stableId = (chat: unknown, profile: TabsProfile) =>
  profile.identityKeys.map((key) => prop(chat, key)).find((id) => typeof id === "string") ??
  profile.scopeKey

const scopeOf = (value: unknown, profile: TabsProfile): ChatScope | undefined => {
  const chat = prop(value, "value")
  const id = typeof prop(chat, profile.scopeKey) === "string" ? stableId(chat, profile) : undefined
  const get = method(value, "get")
  const watch = method(value, "watch")
  if (!isObject(value) || typeof id !== "string" || get === undefined || watch === undefined) {
    return undefined
  }
  return {
    raw: value,
    id,
    get: (atom) => get(atom),
    watch: (listener) => {
      const stop = watch((reader: unknown) => {
        listener((atom) => method(reader, "get")?.(atom))
      })
      return () => {
        if (typeof stop === "function") Reflect.apply(stop, undefined, [])
      }
    },
  }
}

/** The store context above the main view, holding the chat's tabs (undefined off a chat view). */
export const findScope = (doc: Document, profile: TabsProfile) => {
  const element = doc.querySelector(profile.scopeElement)
  if (element === null) return
  return providersAbove(element)
    .map(({ value }) => scopeOf(value, profile))
    .find((scope) => scope !== undefined)
}

/** The chat view's scope; off a chat view (Settings, other pages) the app goes home first. */
export const chatScope = (doc: Document, profile: BuildProfile) =>
  Effect.gen(function* () {
    const element = doc.querySelector(profile.react.contextElement)
    const router = element === null ? undefined : routerAbove(element)
    if (findScope(doc, profile.tabs) === undefined && router !== undefined) {
      yield* Effect.promise(() => router.navigate(profile.react.routes.home))
      for (let poll = 0; poll < 12 && findScope(doc, profile.tabs) === undefined; poll += 1) {
        yield* Effect.sleep("250 millis")
      }
    }
    return findScope(doc, profile.tabs)
  })
