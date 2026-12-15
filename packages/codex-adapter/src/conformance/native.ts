import type { ContextMenu } from "@chatgpt-mod/sdk"
import { Effect, Exit, Scope } from "effect"

import type { BuildProfile, MenuPath } from "../profiles.ts"
import { SURFACE_ATTRIBUTES } from "../surfaces/attributes.ts"
import type { CoreBridge } from "../traffic/channel.ts"
import { type Check, check } from "./checks.ts"

export type { Check } from "./checks.ts"

/** What the context menus of the core expose to the probe. */
interface Menus {
  readonly service: ContextMenu["Service"]
  readonly available: Readonly<Record<MenuPath, boolean>>
  readonly hasSection: (content: Element) => boolean
  readonly refresh: () => void
}

export interface NativeContext {
  readonly doc: Document
  readonly profile: BuildProfile
  readonly bridge: CoreBridge | undefined
  readonly menus: Menus
}

const LOADER = "packages/loader/src/main"
const PROBE_LABEL = "chatgpt-mod conformance"

/** Asks the bridge; the reply, or null when it fails or does not answer in 3 s. */
const ask = (
  bridge: CoreBridge | undefined,
  channel: (b: CoreBridge) => string,
  payload: unknown,
) =>
  bridge === undefined
    ? Effect.succeed(null)
    : Effect.tryPromise(() => bridge.invoke(channel(bridge), payload)).pipe(
        Effect.timeoutOrElse({ duration: "3 seconds", orElse: () => Effect.succeed(null) }),
        Effect.orElseSucceed((): unknown => null),
      )

const flag = (value: unknown, key: string) =>
  typeof value === "object" && value !== null && Reflect.get(value, key) === true

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined

const region = (element: Element) => {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element)
  if (style === undefined) return ""
  const value = style.getPropertyValue("app-region")
  return value === "" ? style.getPropertyValue("-webkit-app-region") : value
}

/** The caption bar is a drag region of the window; the core's host in it must not drag. */
const captionRegion = (ctx: NativeContext): Check => {
  const fix = `${ctx.profile.source} (anchors["window.caption-bar"], hostStyles)`
  const parent = ctx.profile.anchors["window.caption-bar"]?.(ctx.doc)[0]?.parent
  if (parent === undefined) return check("window.caption-bar.region", false, "not on screen", fix)
  const host = ctx.doc.querySelector(`[${SURFACE_ATTRIBUTES.anchor}="window.caption-bar"]`)
  const hostRegion = host === null ? "no-drag (not mounted)" : region(host)
  return check(
    "window.caption-bar.region",
    region(parent) === "drag" && hostRegion.startsWith("no-drag"),
    `caption bar region "${region(parent)}", core host "${hostRegion}"`,
    fix,
    "degraded",
  )
}

/** Opens the menu of the probe element with a temporary entry and looks for the "Mods" section. */
const reactMenu = (ctx: NativeContext): Effect.Effect<Check> =>
  Effect.gen(function* () {
    const fix = `${ctx.profile.source} (menus.react, menus.probe)`
    const element =
      ctx.profile.menus.probe === "" ? null : ctx.doc.querySelector(ctx.profile.menus.probe)
    if (element === null) {
      return { id: "menu.react", status: "skipped", detail: "no element to right-click" }
    }
    const scope = Scope.makeUnsafe()
    yield* Scope.provide(
      ctx.menus.service.add({
        owner: { id: "codex-adapter", name: "Codex adapter" },
        kinds: ["chat", "project", "message", "link", "selection", "composer"],
        resolve: () => ({
          order: 0,
          entry: { label: PROBE_LABEL, icon: null, enabled: true, select: null, submenu: null },
        }),
      }),
      scope,
    )
    const box = element.getBoundingClientRect()
    const init = {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: box.x + 8,
      clientY: box.y + 4,
    }
    element.dispatchEvent(new MouseEvent("contextmenu", init))
    yield* Effect.sleep("400 millis")
    ctx.menus.refresh()
    const contents = [...ctx.doc.querySelectorAll(ctx.profile.menus.react.content)]
    const content = contents.find((candidate) => ctx.menus.hasSection(candidate))
    const styled = content !== undefined && ctx.profile.menus.react.classes(content).item !== ""
    for (const open of contents) {
      open.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    }
    yield* Scope.close(scope, Exit.void)
    if (contents.length === 0) return check("menu.react", false, "no page menu opened", fix)
    return check(
      "menu.react",
      styled,
      content === undefined ? "Mods section missing" : "Mods section added, page classes found",
      fix,
      content === undefined ? "broken" : "degraded",
    )
  })

/**
 * Native capabilities on this build (docs/adr/0020, 0021): page menus (live), the interceptions
 * of native menus, the main-process hooks, window state and shortcuts.
 */
export const nativeChecks = (ctx: NativeContext) =>
  Effect.gen(function* () {
    const info = yield* ask(ctx.bridge, (bridge) => bridge.channels.nativeInfo, null)
    const state = yield* ask(ctx.bridge, (bridge) => bridge.channels.windowState, {
      window: "self",
    })
    const checks: ReadonlyArray<Check> = [
      yield* reactMenu(ctx),
      check(
        "menu.page",
        ctx.menus.available.page,
        `native page menus (${ctx.profile.menus.page.channel}) intercepted`,
        `${ctx.profile.source} (menus.page) and packages/loader/src/preload`,
        "degraded",
      ),
      check(
        "menu.main",
        flag(info, "menuHook"),
        `Menu.prototype.popup wrapped; menus ${JSON.stringify(field(info, "menus") ?? null)}`,
        `${LOADER}/electron/menu.ts`,
        "degraded",
      ),
      check(
        "window.state",
        typeof state === "object" && state !== null,
        "state of this window read through the bridge",
        `${LOADER}/electron/window.ts`,
        "degraded",
      ),
      check(
        "shortcuts.main",
        flag(info, "shortcuts"),
        "before-input-event observed",
        `${LOADER}/electron/shortcuts.ts`,
        "degraded",
      ),
      captionRegion(ctx),
    ]
    return checks
  })
