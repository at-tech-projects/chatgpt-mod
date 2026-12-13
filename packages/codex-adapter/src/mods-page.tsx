import type { Owner } from "@chatgpt-mod/sdk"
import { Button, Icon, SearchField } from "@chatgpt-mod/ui"
import {
  type KeyboardEvent,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { createPortal } from "react-dom"

import type { ModsDirectory, ModsSnapshot } from "./mods-directory.ts"

/** From this many mods, the list offers a search field. */
export const SEARCH_FROM = 8
const ROW = ".cgm-mods__row"

export interface ModsPageProps {
  readonly mods: ModsDirectory
  readonly titleClass: string
  /** Scroll container of the page; carries data-view for the stylesheet. */
  readonly scroller: HTMLElement
  /** Column moved when the view changes. */
  readonly column: HTMLElement
  /** Element after the settings content that receives the list of mods. */
  readonly list: HTMLElement
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()

const matching = (mods: ReadonlyArray<Owner>, query: string) => {
  const wanted = fold(query.trim())
  if (wanted === "") return mods
  return mods.filter((owner) => fold(owner.name).includes(wanted) || owner.id.includes(wanted))
}

const graphemes = new Intl.Segmenter()

/** First character as a reader sees it: an emoji or an accented letter stays whole. */
const initial = (name: string) => {
  const first = graphemes.segment(name.trim())[Symbol.iterator]().next()
  return first.done === true ? "?" : first.value.segment.toLocaleUpperCase()
}

const ModRow = ({
  owner,
  open,
}: {
  readonly owner: Owner
  readonly open: (id: string) => void
}) => (
  <button
    type="button"
    className="cgm-mods__row"
    data-mod-id={owner.id}
    onClick={() => {
      open(owner.id)
    }}
  >
    <span className="cgm-mods__tile" aria-hidden="true">
      {initial(owner.name)}
    </span>
    <span className="cgm-mods__name">{owner.name}</span>
    <Icon name="chevron-right" className="cgm-mods__chevron" />
  </button>
)

const step = (key: string, index: number, count: number) => {
  if (key === "ArrowDown") return Math.min(index + 1, count - 1)
  if (key === "ArrowUp") return index - 1
  if (index === -1) return null
  if (key === "Home") return 0
  if (key === "End") return count - 1
  return null
}

/** Arrows move between rows, from the search field down and back up to it. */
const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROW)]
  const index = rows.findIndex((row) => row === event.target)
  const next = step(event.key, index, rows.length)
  if (next === null || rows.length === 0 || (index === -1 && next < 0)) return
  event.preventDefault()
  if (next < 0) event.currentTarget.querySelector("input")?.focus()
  else rows[next]?.focus()
}

interface ListProps {
  readonly mods: ReadonlyArray<Owner>
  readonly query: string
  readonly setQuery: (query: string) => void
  readonly open: (id: string) => void
}

const Rows = ({ mods, query, open }: ListProps) => {
  const visible = matching(mods, query)
  if (mods.length === 0)
    return <p className="cgm-mods__empty">Aucun plugin n’ajoute de réglages pour l’instant.</p>
  if (visible.length === 0)
    return (
      <p className="cgm-mods__empty" role="status">
        Aucun mod ne correspond à « {query.trim()} ».
      </p>
    )
  return (
    <ul className="cgm-mods__rows">
      {visible.map((owner) => (
        <li key={owner.id}>
          <ModRow owner={owner} open={open} />
        </li>
      ))}
    </ul>
  )
}

/** Every mod with settings, sorted by name, searchable once the list gets long. */
const ModList = (props: ListProps) => {
  const heading = useId()
  const first = matching(props.mods, props.query)[0]
  const openFirst = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return
    if (props.query.trim() !== "" && first !== undefined) props.open(first.id)
  }
  return (
    <section
      className="cgm-mods__list"
      aria-labelledby={heading}
      onKeyDown={(event) => {
        openFirst(event)
        moveFocus(event)
      }}
    >
      <div className="cgm-mods__list-header">
        <h2 id={heading} className="cgm-mods__heading">
          Réglages par mod
        </h2>
        {props.mods.length === 0 ? null : (
          <span className="cgm-mods__count">{props.mods.length}</span>
        )}
      </div>
      {props.mods.length < SEARCH_FROM ? null : (
        <SearchField
          value={props.query}
          onChange={props.setQuery}
          placeholder="Rechercher un mod"
        />
      )}
      <Rows {...props} />
    </section>
  )
}

/**
 * Pushes the column from the side the user is going to; a fade when motion is reduced. A newer
 * animation replaces a running one on the same properties, so quick back-and-forth never waits.
 */
const slide = (column: HTMLElement, direction: 1 | -1) => {
  if (typeof column.animate !== "function") return
  const still = column.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)")
  const reduced = still?.matches === true
  const from = reduced
    ? { opacity: 0 }
    : { opacity: 0, transform: `translateX(${direction * 12}px)` }
  column.animate([from, { opacity: 1, transform: "none" }], {
    duration: reduced ? 120 : 220,
    easing: "cubic-bezier(0.2, 0, 0, 1)",
  })
}

/** Scroll, focus and motion when a mod's page opens or closes. */
const useViewChange = (
  current: string | null,
  { scroller, column, list }: ModsPageProps,
  title: RefObject<HTMLHeadingElement | null>,
) => {
  const previous = useRef(current)
  const saved = useRef(0)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = current
    scroller.dataset["view"] = current === null ? "index" : "detail"
    if (from === current) return
    if (current === null) {
      scroller.scrollTop = saved.current
      const rows = [...list.querySelectorAll<HTMLElement>(ROW)]
      rows.find((row) => row.dataset["modId"] === from)?.focus({ preventScroll: true })
    } else {
      if (from === null) saved.current = scroller.scrollTop
      scroller.scrollTop = 0
      title.current?.focus({ preventScroll: true })
    }
    slide(column, current === null ? -1 : 1)
  }, [current, scroller, column, list, title])
}

interface HeaderProps {
  readonly titleClass: string
  readonly title: RefObject<HTMLHeadingElement | null>
}

const IndexHeader = ({ titleClass, core }: HeaderProps & { readonly core: boolean }) => (
  <div className="cgm-mods__header" data-view="index">
    <h1 className={titleClass}>Mods</h1>
    <p className="cgm-mods__intro">
      Réglages des plugins chatgpt-mod, enregistrés dans config.json.
    </p>
    {core ? <h2 className="cgm-mods__heading cgm-mods__general">Général</h2> : null}
  </div>
)

const DetailHeader = (
  props: HeaderProps & { readonly owner: Owner; readonly back: () => void },
) => (
  <div className="cgm-mods__header" data-view="detail">
    <Button
      className="cgm-mods__back"
      variant="ghost"
      size="sm"
      icon="chevron-left"
      aria-label="Retour aux mods"
      onClick={props.back}
    >
      Mods
    </Button>
    <h1 ref={props.title} tabIndex={-1} className={`${props.titleClass} cgm-mods__title`}>
      {props.owner.name}
    </h1>
  </div>
)

const openMod = (snapshot: ModsSnapshot) =>
  snapshot.mods.find((owner) => owner.id === snapshot.current)

/**
 * The Mods page (docs/adr/0031): the core's settings and the list of mods, or the page of one
 * mod with a way back. Plugin sections render between the header and the list (slots.ts).
 */
export const ModsPage = (props: ModsPageProps) => {
  const snapshot = useSyncExternalStore(props.mods.subscribe, props.mods.snapshot)
  const [query, setQuery] = useState("")
  const title = useRef<HTMLHeadingElement>(null)
  const open = openMod(snapshot)
  useViewChange(open?.id ?? null, props, title)
  if (open !== undefined) {
    const back = () => {
      props.mods.open(null)
    }
    return <DetailHeader titleClass={props.titleClass} title={title} owner={open} back={back} />
  }
  const list = (
    <ModList mods={snapshot.mods} query={query} setQuery={setQuery} open={props.mods.open} />
  )
  return (
    <>
      <IndexHeader titleClass={props.titleClass} title={title} core={snapshot.core} />
      {createPortal(list, props.list)}
    </>
  )
}
