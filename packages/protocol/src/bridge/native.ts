import { Schema } from "effect"

/**
 * Bridge payloads of the native capabilities (docs/adr/0020 menus, docs/adr/0021 windows and
 * shortcuts). The main process decodes each of them: only these declared actions exist.
 */

const Id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120))
const Label = Schema.String.check(Schema.isMaxLength(200))
/** Rasterized by the main process like the app's own icons (SVG drawn with currentColor). */
const Icon = Schema.String.check(
  Schema.isPattern(/^data:image\/(svg\+xml|png)[;,]/u),
  Schema.isMaxLength(20_000),
)

const Leaf = {
  id: Id,
  label: Label,
  icon: Schema.optionalKey(Icon),
  enabled: Schema.optionalKey(Schema.Boolean),
  /** A separator line (id and label are ignored). */
  separator: Schema.optionalKey(Schema.Boolean),
}

const NativeMenuLeaf = Schema.Struct(Leaf)

/** One entry of a native menu; submenus have one level. */
export const NativeMenuItem = Schema.Struct({
  ...Leaf,
  submenu: Schema.optionalKey(Schema.Array(NativeMenuLeaf).check(Schema.isMaxLength(50))),
})
export type NativeMenuItem = typeof NativeMenuItem.Type

/** Bridge request: entries to add to the next menu the main process shows for this page. */
export const ContextMenuPrepare = Schema.Struct({
  items: Schema.Array(NativeMenuItem).check(Schema.isMaxLength(50)),
})
export type ContextMenuPrepare = typeof ContextMenuPrepare.Type

/** Bridge event: the entry chosen in a main-built menu. */
export const ContextMenuSelect = Schema.Struct({ id: Id })
export type ContextMenuSelect = typeof ContextMenuSelect.Type

const PanelKey = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/u))

/** "self": the window of the sender; "<plugin>/<panel>": a panel window opened by the core. */
export const WindowTarget = Schema.Union([Schema.Literal("self"), PanelKey])
export type WindowTarget = typeof WindowTarget.Type

const Coordinate = Schema.Int.check(Schema.isBetween({ minimum: -32_000, maximum: 32_000 }))
const Size = Schema.Int.check(Schema.isBetween({ minimum: 100, maximum: 16_000 }))

/** The actions a plugin can ask for, and nothing else. */
export const WindowAction = Schema.Union([
  Schema.Struct({
    type: Schema.Literals(["minimize", "maximize", "restore", "toggle-maximize", "focus", "close"]),
  }),
  Schema.Struct({
    type: Schema.Literals(["set-full-screen", "set-always-on-top"]),
    value: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("set-bounds"),
    bounds: Schema.Struct({
      x: Schema.optionalKey(Coordinate),
      y: Schema.optionalKey(Coordinate),
      width: Schema.optionalKey(Size),
      height: Schema.optionalKey(Size),
    }),
  }),
])
export type WindowAction = typeof WindowAction.Type

/** Bridge request: apply one action to a window. */
export const WindowControl = Schema.Struct({ window: WindowTarget, action: WindowAction })
export type WindowControl = typeof WindowControl.Type

/** Bridge request: the state of a window (its changes then arrive as WindowStateChanged). */
export const WindowQuery = Schema.Struct({ window: WindowTarget })
export type WindowQuery = typeof WindowQuery.Type

export const WindowState = Schema.Struct({
  focused: Schema.Boolean,
  minimized: Schema.Boolean,
  maximized: Schema.Boolean,
  fullScreen: Schema.Boolean,
  alwaysOnTop: Schema.Boolean,
  bounds: Schema.Struct({
    x: Schema.Finite,
    y: Schema.Finite,
    width: Schema.Finite,
    height: Schema.Finite,
  }),
})
export type WindowState = typeof WindowState.Type

/** Bridge event: a window (named as the receiving page names it) changed; null once closed. */
export const WindowStateChanged = Schema.Struct({
  window: WindowTarget,
  state: Schema.NullOr(WindowState),
})
export type WindowStateChanged = typeof WindowStateChanged.Type

/** A key chord: "code" for letters and digits (layout independent), "key" otherwise. */
export const ShortcutChord = Schema.Struct({
  id: Id,
  key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  code: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(32))),
  ctrl: Schema.Boolean,
  alt: Schema.Boolean,
  shift: Schema.Boolean,
  meta: Schema.Boolean,
})
export type ShortcutChord = typeof ShortcutChord.Type

/** Bridge request: every window-wide shortcut of the sending page. */
export const ShortcutsSet = Schema.Struct({
  shortcuts: Schema.Array(ShortcutChord).check(Schema.isMaxLength(200)),
})
export type ShortcutsSet = typeof ShortcutsSet.Type

export const ShortcutPressed = Schema.Struct({ id: Id })
export type ShortcutPressed = typeof ShortcutPressed.Type

/** Main-process hooks in place, for the conformance probe. */
export const NativeInfo = Schema.Struct({
  /** Menu.prototype.popup is wrapped: entries can join menus the main process builds. */
  menuHook: Schema.Boolean,
  /** The sender's window is known (window controls work on it). */
  window: Schema.Boolean,
  /** before-input-event is observed on the sender (window-wide shortcuts). */
  shortcuts: Schema.Boolean,
  /** Menus since start: entries prepared by pages, app menus extended, menus of our own shown,
   * and those still open. */
  menus: Schema.Struct({
    prepared: Schema.Int,
    appended: Schema.Int,
    own: Schema.Int,
    open: Schema.Int,
  }),
})
export type NativeInfo = typeof NativeInfo.Type
