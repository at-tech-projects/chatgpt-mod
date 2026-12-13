import type { ResolvedMenuEntry } from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import { createElement, type CSSProperties, useState } from "react"
import { createRoot, type Root } from "react-dom/client"

import type { DomWatcher } from "../page/dom.ts"
import type { BuildProfile } from "../profiles.ts"
import { SECTION_TITLE } from "./entries.ts"
import { svgIcon } from "./icons.ts"
import type { MenuEntries } from "./native.ts"
import type { Triggers } from "./trigger.ts"

type Classes = ReturnType<BuildProfile["menus"]["react"]["classes"]>

/** Marks the plugin section added to a menu of the page. */
export const SECTION_ATTRIBUTE = "data-chatgpt-mod-menu-section"

const TITLE_STYLE: CSSProperties = { padding: "4px 8px 2px", fontSize: 11, opacity: 0.6 }
const FALLBACK_ITEM: CSSProperties = { display: "flex", padding: "6px 8px", cursor: "default" }
const FALLBACK_LINE: CSSProperties = { borderTop: "1px solid currentColor", opacity: 0.15 }

const or = (className: string) => (className === "" ? undefined : className)

const Glyph = ({ name, classes }: { readonly name: string | null; readonly classes: Classes }) => {
  const url = svgIcon(name)
  if (url === null) return null
  const size = classes.icon === "" ? { width: 16, height: 16 } : {}
  const mask = { maskImage: `url("${url}")`, maskRepeat: "no-repeat", maskSize: "contain" }
  return (
    <span className={or(classes.iconSlot)}>
      <span
        aria-hidden="true"
        className={or(classes.icon)}
        style={{ display: "inline-block", backgroundColor: "currentColor", ...size, ...mask }}
      />
    </span>
  )
}

interface EntryProps {
  readonly entry: ResolvedMenuEntry
  readonly classes: Classes
  readonly close: () => void
  readonly depth: number
}

const Row = (props: EntryProps & { readonly open: boolean; readonly activate: () => void }) => {
  const { entry, classes, depth, open, activate } = props
  return (
    <div
      role="menuitem"
      tabIndex={-1}
      aria-disabled={!entry.enabled}
      aria-expanded={entry.submenu === null ? undefined : open}
      className={or(classes.item)}
      style={{
        ...(classes.item === "" ? FALLBACK_ITEM : {}),
        ...(entry.enabled ? {} : { opacity: 0.5 }),
        ...(depth > 0 ? { paddingInlineStart: 28 } : {}),
      }}
      onClick={activate}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return
        event.preventDefault()
        activate()
      }}
    >
      <span className={or(classes.row)}>
        <Glyph name={entry.icon} classes={classes} />
        <span className={or(classes.label)}>{entry.label}</span>
        {entry.submenu === null ? null : (
          <span aria-hidden="true" style={{ marginInlineStart: "auto", opacity: 0.5 }}>
            {open ? "▾" : "▸"}
          </span>
        )}
      </span>
    </div>
  )
}

/** One plugin entry; a submenu unfolds in place (one level). */
const Entry = (props: EntryProps) => {
  const { entry, classes, close } = props
  const [open, setOpen] = useState(false)
  const submenu = entry.submenu
  const activate = () => {
    if (!entry.enabled) return
    if (submenu !== null) {
      setOpen(!open)
      return
    }
    entry.select?.()
    close()
  }
  return (
    <>
      <Row {...props} open={open} activate={activate} />
      {open && submenu !== null
        ? submenu.map((sub, index) =>
            sub === "separator" ? (
              <Line key={`line-${index}`} classes={classes} />
            ) : (
              <Entry
                key={`${index}:${sub.label}`}
                entry={sub}
                classes={classes}
                close={close}
                depth={1}
              />
            ),
          )
        : null}
    </>
  )
}

const Line = ({ classes }: { readonly classes: Classes }) => (
  <div
    role="separator"
    className={or(classes.separator)}
    style={classes.separator === "" ? FALLBACK_LINE : undefined}
  />
)

const Section = (props: {
  readonly entries: ReadonlyArray<ResolvedMenuEntry>
  readonly classes: Classes
  readonly close: () => void
}) => (
  <>
    <Line classes={props.classes} />
    <div role="presentation" style={TITLE_STYLE}>
      {SECTION_TITLE}
    </div>
    {props.entries.map((entry, index) => (
      <Entry
        key={`${index}:${entry.label}`}
        entry={entry}
        classes={props.classes}
        close={props.close}
        depth={0}
      />
    ))}
  </>
)

/** Closes a menu of the page the way the user does (Escape). */
const closeMenu = (content: Element) => () => {
  content.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
}

/**
 * Context menus the page renders itself (Radix on 26.1201): a "Mods" section is appended to each
 * root menu opened by a right click (or a row's "more" button), styled with the page's own
 * classes, and removed with the menu.
 */
export const injectReactMenus = (
  doc: Document,
  profile: BuildProfile,
  watcher: DomWatcher,
  triggers: Triggers,
  menus: MenuEntries,
) =>
  Effect.gen(function* () {
    const react = profile.menus.react
    const mounted = new Map<Element, { readonly container: HTMLElement; readonly root: Root }>()
    const seen = new WeakSet<Element>()
    const unmount = (content: Element) => {
      const entry = mounted.get(content)
      entry?.root.unmount()
      entry?.container.remove()
      mounted.delete(content)
    }
    const augment = (content: Element) => {
      seen.add(content)
      if (!menus.active() || !react.isRoot(content, doc)) return
      const trigger = triggers.take()
      const entries = trigger === null ? [] : menus.entriesFor(trigger.targets)
      if (entries.length === 0) return
      const container = doc.createElement("div")
      container.setAttribute(SECTION_ATTRIBUTE, "")
      container.style.display = "contents"
      content.append(container)
      const root = createRoot(container)
      const props = { entries, classes: react.classes(content), close: closeMenu(content) }
      root.render(createElement(Section, props))
      mounted.set(content, { container, root })
    }
    const refresh = () => {
      for (const [content, { container }] of mounted) {
        if (!content.isConnected) unmount(content)
        else if (content.lastElementChild !== container) content.append(container)
      }
      for (const content of doc.querySelectorAll(react.content)) {
        if (!seen.has(content)) augment(content)
      }
    }
    yield* watcher.subscribe(refresh)
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const content of mounted.keys()) unmount(content)
      }),
    )
    return { refresh }
  })
